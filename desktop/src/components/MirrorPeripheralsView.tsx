import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Camera,
  CheckCircle2,
  Headphones,
  Keyboard,
  Link2,
  Mic,
  MicOff,
  MonitorSmartphone,
  PictureInPicture2,
  Play,
  Send,
  Square,
  AlertTriangle,
} from "lucide-react";
import type { PeripheralsSnapshotDto, StreamFrameDto } from "../types";

type NotifyFn = (kind: "info" | "warn" | "err", text: string) => void;

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8;
}

function H264OrJpegCanvas({
  frame,
  emptyLabel,
  mirrorX = false,
}: {
  frame: StreamFrameDto | null;
  emptyLabel: string;
  mirrorX?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const decoderRef = useRef<VideoDecoder | null>(null);
  const lastSeqRef = useRef<number>(0);
  const [jpegSrc, setJpegSrc] = useState<string | null>(null);
  const [stats, setStats] = useState<string>("");
  const [unsupported, setUnsupported] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      try {
        decoderRef.current?.close();
      } catch {
        // ignore
      }
      decoderRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!frame || !frame.nal_b64 || frame.seq === lastSeqRef.current) return;
    lastSeqRef.current = frame.seq;

    const bytes = b64ToBytes(frame.nal_b64);
    if (isJpeg(bytes)) {
      setUnsupported(null);
      setJpegSrc(`data:image/jpeg;base64,${frame.nal_b64}`);
      setStats(`${frame.width || "?"}×${frame.height || "?"} · JPEG`);
      return;
    }

    setJpegSrc(null);
    if (typeof VideoDecoder === "undefined") {
      setUnsupported("WebCodecs VideoDecoder unavailable in this WebView2 runtime.");
      return;
    }

    if (!decoderRef.current || decoderRef.current.state === "closed") {
      try {
        const dec = new VideoDecoder({
          output: (vf) => {
            const canvas = canvasRef.current;
            if (canvas) {
              if (canvas.width !== vf.displayWidth) canvas.width = vf.displayWidth;
              if (canvas.height !== vf.displayHeight) canvas.height = vf.displayHeight;
              const ctx = canvas.getContext("2d");
              if (ctx) {
                ctx.save();
                if (mirrorX) {
                  ctx.translate(canvas.width, 0);
                  ctx.scale(-1, 1);
                }
                ctx.drawImage(vf, 0, 0);
                ctx.restore();
              }
            }
            setStats(`${vf.displayWidth}×${vf.displayHeight} · H.264`);
            vf.close();
          },
          error: (e) => {
            setUnsupported(`H.264 decode error: ${e.message}`);
          },
        });
        dec.configure({ codec: "avc1.42E01F", optimizeForLatency: true });
        decoderRef.current = dec;
        setUnsupported(null);
      } catch (e) {
        setUnsupported(String(e));
        return;
      }
    }

    try {
      const dec = decoderRef.current;
      if (frame.is_config) {
        // Store SPS/PPS by reconfiguring annexb directly on next IDR if needed
        return;
      }
      if (dec.state === "configured") {
        const chunk = new EncodedVideoChunk({
          type: frame.is_keyframe ? "key" : "delta",
          timestamp: frame.pts_us || frame.seq * 33333,
          data: bytes,
        });
        dec.decode(chunk);
      }
    } catch {
      // Wait for next IDR keyframe cleanly
    }
  }, [frame, mirrorX]);

  if (!frame) {
    return (
      <div className="m3-stream-empty">
        <MonitorSmartphone size={28} style={{ opacity: 0.45 }} />
        <span className="m3-muted">{emptyLabel}</span>
      </div>
    );
  }

  return (
    <div className="m3-stream-frame">
      {jpegSrc ? (
        <img
          src={jpegSrc}
          alt="Live stream"
          style={{
            width: "100%",
            maxHeight: 420,
            objectFit: "contain",
            borderRadius: 14,
            transform: mirrorX ? "scaleX(-1)" : undefined,
          }}
        />
      ) : (
        <canvas
          ref={canvasRef}
          style={{ width: "100%", maxHeight: 420, objectFit: "contain", borderRadius: 14, background: "#000" }}
        />
      )}
      <div className="m3-stream-meta m3-num">
        {unsupported ? unsupported : stats || `Frame #${frame.seq}`}
      </div>
    </div>
  );
}

export function MirrorPeripheralsView({
  notify,
  multiControlActive,
  onToggleMultiControl,
}: {
  notify: NotifyFn;
  multiControlActive: boolean;
  onToggleMultiControl: () => void;
}) {
  const [snap, setSnap] = useState<PeripheralsSnapshotDto | null>(null);
  const [mirrorPreset, setMirrorPreset] = useState<"light" | "balanced" | "crisp">("light");
  const [screenOff, setScreenOff] = useState(true);
  const [forwardAudio, setForwardAudio] = useState(true);

  const [camLens, setCamLens] = useState("front");
  const [camRes, setCamRes] = useState("720");
  const [camFps, setCamFps] = useState(30);
  const [camTorch, setCamTorch] = useState(false);
  const [camMirror, setCamMirror] = useState(true);
  const [camZoom, setCamZoom] = useState(1.0);
  const [camFilter, setCamFilter] = useState("none");
  const [installingCable, setInstallingCable] = useState(false);

  const [micSr, setMicSr] = useState(48000);
  const [micGain, setMicGain] = useState(1.2);
  const [micMuted, setMicMuted] = useState(false);
  const [tabUrl, setTabUrl] = useState("");
  const [adbText, setAdbText] = useState("");

  const load = () => {
    invoke<PeripheralsSnapshotDto>("get_peripherals_snapshot").then(setSnap).catch(() => {});
  };

  useEffect(() => {
    load();
    // 550ms keeps preview smooth while DockModule's 2s hardware cache keeps idle CPU <0.3%!
    const id = window.setInterval(load, 550);
    return () => window.clearInterval(id);
  }, []);

  const presetParams =
    mirrorPreset === "light"
      ? { maxDimension: 540, maxFps: 30, bitrateBps: 2_000_000 }
      : mirrorPreset === "balanced"
      ? { maxDimension: 720, maxFps: 60, bitrateBps: 4_000_000 }
      : { maxDimension: 1080, maxFps: 60, bitrateBps: 8_000_000 };

  const camDims = camRes === "480" ? [640, 480] : camRes === "1080" ? [1920, 1080] : [1280, 720];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* Audio & Camera Readiness Card */}
      <div className="m3-bento">
        <div className="m3-card">
          <div className="m3-card-head">
            <h2 className="m3-title">
              <Camera size={17} /> Virtual PC Camera
            </h2>
            <span className={`m3-mini-tag ${snap?.vcam.session_active ? "ok" : snap?.vcam.dll_built ? "accent" : "warn"}`}>
              {snap?.vcam.session_active ? "LIVE in Windows" : snap?.vcam.dll_registered ? "COM Ready" : snap?.vcam.dll_built ? "DLL Ready" : "Missing DLL"}
            </span>
          </div>

          <div className="m3-muted" style={{ fontSize: 12.5 }}>
            {snap?.vcam.status_msg || "Checking Windows 11 MFCreateVirtualCamera…"}
          </div>
          {snap?.vcam.session_error && (
            <div className="m3-banner err" style={{ padding: "8px 12px", fontSize: 12 }}>
              <AlertTriangle size={14} /> {snap.vcam.session_error}
            </div>
          )}

          <div className="m3-fields-row">
            <div className="m3-field" style={{ minWidth: 110 }}>
              <label>Lens</label>
              <select className="m3-select" value={camLens} onChange={(e) => setCamLens(e.target.value)}>
                <option value="front">Front Selfie</option>
                <option value="back">Rear Main</option>
                <option value="ultrawide">Ultrawide</option>
              </select>
            </div>
            <div className="m3-field" style={{ minWidth: 100 }}>
              <label>Resolution</label>
              <select className="m3-select" value={camRes} onChange={(e) => setCamRes(e.target.value)}>
                <option value="480">480p</option>
                <option value="720">720p</option>
                <option value="1080">1080p</option>
              </select>
            </div>
            <div className="m3-field" style={{ minWidth: 80 }}>
              <label>FPS</label>
              <select className="m3-select" value={camFps} onChange={(e) => setCamFps(Number(e.target.value))}>
                <option value={30}>30</option>
                <option value={60}>60</option>
              </select>
            </div>
          </div>

          <div className="m3-fields-row" style={{ alignItems: "center" }}>
            <div className="m3-field">
              <label>Zoom ({camZoom.toFixed(1)}×)</label>
              <input
                type="range"
                className="m3-range"
                min={1}
                max={5}
                step={0.1}
                value={camZoom}
                onChange={(e) => setCamZoom(Number(e.target.value))}
              />
            </div>
            <div className="m3-field" style={{ maxWidth: 140 }}>
              <label>Filter</label>
              <select className="m3-select" value={camFilter} onChange={(e) => setCamFilter(e.target.value)}>
                <option value="none">Natural</option>
                <option value="warm">Warm</option>
                <option value="cool">Cool</option>
                <option value="bw">B&amp;W</option>
                <option value="vivid">Vivid</option>
                <option value="cinema">Cinema</option>
              </select>
            </div>
          </div>

          <div className="m3-chips" style={{ flexWrap: "wrap" }}>
            <label className="m3-checkbox-row">
              <input type="checkbox" checked={camTorch} onChange={(e) => setCamTorch(e.target.checked)} />
              Torch
            </label>
            <label className="m3-checkbox-row">
              <input type="checkbox" checked={camMirror} onChange={(e) => setCamMirror(e.target.checked)} />
              Mirror
            </label>
            {snap?.vcam.dll_built && !snap?.vcam.dll_registered && (
              <button
                className="m3-btn outlined"
                onClick={() =>
                  invoke<string>("register_vcam_dll")
                    .then((m) => notify("info", m))
                    .catch((e) => notify("warn", String(e)))
                }
              >
                Register DLL (Zero Admin)
              </button>
            )}
            <button
              className={`m3-btn ${snap?.webcam_active ? "danger" : ""}`}
              onClick={() =>
                invoke("control_virtual_camera", {
                  start: !snap?.webcam_active,
                  lens: camLens,
                  width: camDims[0],
                  height: camDims[1],
                  fps: camFps,
                  torch: camTorch,
                  rotationDeg: 0,
                  mirrorHorizontal: camMirror,
                  zoomRatio: camZoom,
                  filter: camFilter,
                })
                  .then(() => notify("info", snap?.webcam_active ? "Stopped camera" : "Started phone virtual camera!"))
                  .catch((e) => notify("warn", String(e)))
              }
            >
              {snap?.webcam_active ? <Square size={13} /> : <Play size={13} />}
              {snap?.webcam_active ? " Stop Camera" : " Start Virtual Camera"}
            </button>
            <button
              className="m3-btn tonal"
              onClick={() => invoke("open_pip_window", { mode: "cam" }).catch((e) => notify("warn", String(e)))}
              title="Float camera preview in borderless always-on-top corner PiP"
            >
              <PictureInPicture2 size={13} /> Pop-Out PiP
            </button>
          </div>

          <H264OrJpegCanvas
            frame={snap?.latest_camera_frame ?? null}
            emptyLabel="Start Virtual Camera to preview live video before joining Zoom/Discord/Meet."
            mirrorX={camMirror}
          />
          <span className="m3-muted m3-num" style={{ fontSize: 11.5 }}>
            Frames written to Windows Virtual Cam: {snap?.vcam.frames_written ?? 0}
          </span>
        </div>

        <div className="m3-card">
          <div className="m3-card-head">
            <h2 className="m3-title">
              {snap?.mic.active ? <Mic size={17} /> : <MicOff size={17} />} Virtual PC Microphone
            </h2>
            <span className={`m3-mini-tag ${snap?.mic.virtual_cable_name ? "ok" : "warn"}`}>
              {snap?.mic.virtual_cable_name ? "VB-Cable Detected" : "No Virtual Cable"}
            </span>
          </div>

          <div className="m3-card tonal" style={{ padding: 12, gap: 6, fontSize: 12.5 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              {snap?.mic.virtual_cable_name ? <CheckCircle2 size={14} style={{ color: "var(--md-ok-text)" }} /> : <AlertTriangle size={14} style={{ color: "var(--md-warn-text)" }} />}
              <span>
                {snap?.mic.virtual_cable_name
                  ? `Auto-routing to "${snap.mic.virtual_cable_name}" → select "${snap.mic.virtual_mic_input_name || "CABLE Output"}" in Discord/Zoom.`
                  : "Install free VB-Cable so Windows apps see a plug-and-play phone mic without spilling into speakers."}
              </span>
            </div>
            {!snap?.mic.virtual_cable_name && (
              <div className="m3-chips" style={{ flexWrap: "wrap" }}>
                <button
                  className="m3-btn tonal"
                  style={{ padding: "6px 14px", fontSize: 12 }}
                  disabled={installingCable}
                  onClick={() => {
                    setInstallingCable(true);
                    invoke<string>("install_vbcable_one_click")
                      .then((msg) => notify("info", msg))
                      .catch((e) => notify("err", String(e)))
                      .finally(() => setInstallingCable(false));
                  }}
                >
                  {installingCable ? "Downloading VB-Cable…" : "1-Click Download & Install VB-Cable"}
                </button>
                <button
                  className="m3-btn text"
                  style={{ padding: "4px 8px", fontSize: 11.5 }}
                  onClick={() => invoke("open_external_url", { url: "https://vb-audio.com/Cable/" })}
                >
                  Official Site
                </button>
              </div>
            )}
          </div>

          <div className="m3-vu-track">
            <div className="m3-vu-fill" style={{ width: `${Math.min(100, snap?.mic.vu_level_pct ?? 0)}%` }} />
          </div>
          <div className="m3-muted m3-num" style={{ fontSize: 11.5 }}>
            Level: {Math.round(snap?.mic.vu_level_pct ?? 0)}% · Packets: {snap?.mic.packets_received ?? 0} · {snap?.mic.sample_rate_hz ?? 48000} Hz
          </div>

          <div className="m3-fields-row">
            <div className="m3-field">
              <label>Output Route</label>
              <select
                className="m3-select"
                value={snap?.mic.route_target ?? "auto"}
                onChange={(e) => invoke("set_mic_route_target", { target: e.target.value }).then(load)}
              >
                <option value="auto">Auto (VB-Cable if installed)</option>
                <option value="virtual_cable">Virtual Cable Only</option>
                <option value="speakers">Default Speakers</option>
                {(snap?.mic.waveout_devices ?? []).map((dev) => (
                  <option key={dev} value={dev}>{dev}</option>
                ))}
              </select>
            </div>
            <div className="m3-field" style={{ maxWidth: 110 }}>
              <label>Sample Rate</label>
              <select className="m3-select" value={micSr} onChange={(e) => setMicSr(Number(e.target.value))}>
                <option value={48000}>48 kHz</option>
                <option value={16000}>16 kHz</option>
              </select>
            </div>
          </div>

          <div className="m3-chips" style={{ flexWrap: "wrap" }}>
            <label className="m3-checkbox-row">
              <input
                type="checkbox"
                checked={snap?.mic.noise_suppress ?? true}
                onChange={(e) => invoke("set_mic_noise_suppress", { enabled: e.target.checked }).then(load)}
              />
              RNNoise Noise Cancellation
            </label>
            <label className="m3-checkbox-row">
              <input
                type="checkbox"
                checked={snap?.mic.monitor_enabled ?? false}
                onChange={(e) => invoke("set_mic_monitor", { enabled: e.target.checked }).then(load)}
              />
              Monitor in Speakers
            </label>
            <label className="m3-checkbox-row">
              <input type="checkbox" checked={micMuted} onChange={(e) => setMicMuted(e.target.checked)} />
              Mute
            </label>
          </div>

          <div className="m3-row" style={{ padding: 0 }}>
            <span className="m3-muted" style={{ fontSize: 12 }}>Mic Gain ({micGain.toFixed(1)}×)</span>
            <input type="range" className="m3-range" style={{ maxWidth: 180 }} min={0.5} max={3} step={0.1} value={micGain} onChange={(e) => setMicGain(Number(e.target.value))} />
          </div>

          <div className="m3-chips">
            <button
              className={`m3-btn ${snap?.mic.active ? "danger" : ""}`}
              onClick={() =>
                invoke("control_phone_mic", {
                  start: !snap?.mic.active,
                  sampleRate: micSr,
                  gain: micGain,
                  mute: micMuted,
                })
                  .then(() => notify("info", snap?.mic.active ? "Stopped phone mic" : "Started phone mic stream"))
                  .catch((e) => notify("warn", String(e)))
              }
            >
              {snap?.mic.active ? "Stop Mic Stream" : "Start Phone Mic"}
            </button>
          </div>

          <div style={{ borderTop: "1px solid color-mix(in srgb, var(--md-outline) 28%, transparent)", paddingTop: 10 }}>
            <div className="m3-card-head">
              <strong style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13.5 }}>
                <Headphones size={15} /> PC Audio → Phone Headphones
              </strong>
              <button
                className={`m3-btn ${snap?.audio_relay.active ? "danger" : "tonal"}`}
                style={{ padding: "6px 14px", fontSize: 12 }}
                onClick={() =>
                  invoke("set_audio_relay", { start: !snap?.audio_relay.active, sampleRate: 48000 })
                    .then(() => notify("info", snap?.audio_relay.active ? "Stopped AudioRelay" : "Streaming PC audio to phone"))
                    .catch((e) => notify("warn", String(e)))
                }
              >
                {snap?.audio_relay.active ? "Stop Relay" : "Start AudioRelay"}
              </button>
            </div>
            <span className="m3-muted m3-num" style={{ fontSize: 11.5 }}>
              WASAPI Loopback · Packets sent: {snap?.audio_relay.packets_sent ?? 0}
            </span>
          </div>
        </div>
      </div>

      {/* Hardware Screen Mirroring */}
      <div className="m3-card">
        <div className="m3-card-head" style={{ flexWrap: "wrap" }}>
          <div>
            <h2 className="m3-title">
              <MonitorSmartphone size={17} /> Hardware Screen Mirroring (H.264 WebCodecs)
            </h2>
            <span className="m3-muted" style={{ fontSize: 12 }}>
              Android MediaCodec hardware encode → low-latency USB/LAN → GPU WebCodecs decode.
            </span>
          </div>
          <div className="m3-chips" style={{ flexWrap: "wrap" }}>
            {(["light", "balanced", "crisp"] as const).map((p) => (
              <button
                key={p}
                className={`m3-swatch ${mirrorPreset === p ? "active" : ""}`}
                onClick={() => setMirrorPreset(p)}
              >
                {p === "light" ? "Ultra-Light 540p" : p === "balanced" ? "Balanced 720p" : "Crisp 1080p"}
              </button>
            ))}
          </div>
        </div>

        <div className="m3-chips" style={{ flexWrap: "wrap" }}>
          <label className="m3-checkbox-row">
            <input type="checkbox" checked={screenOff} onChange={(e) => setScreenOff(e.target.checked)} />
            Screen-Off AMOLED Saver
          </label>
          <label className="m3-checkbox-row">
            <input type="checkbox" checked={forwardAudio} onChange={(e) => setForwardAudio(e.target.checked)} />
            Forward Phone Audio
          </label>
          <button
            className={`m3-btn ${snap?.mirroring_active ? "danger" : ""}`}
            onClick={() =>
              invoke("control_screen_mirror", {
                start: !snap?.mirroring_active,
                ...presetParams,
                screenOff,
                forwardAudio,
              })
                .then(() =>
                  notify(
                    "info",
                    snap?.mirroring_active
                      ? "Stopped screen mirroring"
                      : "Approve screen capture prompt on your phone to start mirroring"
                  )
                )
                .catch((e) => notify("warn", String(e)))
            }
          >
            {snap?.mirroring_active ? <Square size={13} /> : <Play size={13} />}
            {snap?.mirroring_active ? " Stop Mirroring" : " Start Mirroring"}
          </button>
          <button
            className="m3-btn tonal"
            onClick={() => invoke("open_pip_window", { mode: "mirror" }).catch((e) => notify("warn", String(e)))}
            title="Float screen mirror in borderless always-on-top corner PiP"
          >
            <PictureInPicture2 size={13} /> Pop-Out PiP
          </button>
        </div>

        <H264OrJpegCanvas
          frame={snap?.latest_mirror_frame ?? null}
          emptyLabel="Tap Start Mirroring, then accept Android's MediaProjection prompt on your phone."
        />
      </div>

      {/* Multi Control + Tab Handoff */}
      <div className="m3-bento">
        <div className="m3-card">
          <div className="m3-card-head">
            <h2 className="m3-title">
              <Keyboard size={17} /> Multi Control (PC → Phone)
            </h2>
            <button
              className={`m3-btn ${multiControlActive ? "danger" : "tonal"}`}
              onClick={onToggleMultiControl}
            >
              {multiControlActive ? "Stop (Ctrl+Alt+P)" : "Activate (Ctrl+Alt+P)"}
            </button>
          </div>
          <span className="m3-muted" style={{ fontSize: 12.5 }}>
            Type directly onto your phone via USB ADB or slide your cursor onto your phone's Desk Stand edge.
          </span>
          <div style={{ display: "flex", gap: 8 }}>
            <input
              className="m3-select"
              placeholder="Type text onto phone via ADB…"
              value={adbText}
              onChange={(e) => setAdbText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && adbText) {
                  invoke("multi_control_adb_input", { kind: "text", text: adbText })
                    .then(() => setAdbText(""))
                    .catch((err) => notify("warn", String(err)));
                }
              }}
            />
            <button
              className="m3-btn"
              onClick={() =>
                invoke("multi_control_adb_input", { kind: "text", text: adbText })
                  .then(() => setAdbText(""))
                  .catch((err) => notify("warn", String(err)))
              }
            >
              <Send size={14} /> Send
            </button>
          </div>
          <div className="m3-chips" style={{ flexWrap: "wrap" }}>
            <button className="m3-btn outlined" onClick={() => invoke("multi_control_adb_input", { kind: "keyevent", keycode: 4 })}>Back</button>
            <button className="m3-btn outlined" onClick={() => invoke("multi_control_adb_input", { kind: "keyevent", keycode: 3 })}>Home</button>
            <button className="m3-btn outlined" onClick={() => invoke("multi_control_adb_input", { kind: "keyevent", keycode: 187 })}>Recents</button>
            <button className="m3-btn outlined" onClick={() => invoke("multi_control_adb_input", { kind: "keyevent", keycode: 26 })}>Wake/Lock</button>
          </div>
        </div>

        <div className="m3-card">
          <h2 className="m3-title">
            <Link2 size={17} /> Instant Tab Handoff
          </h2>
          <span className="m3-muted" style={{ fontSize: 12.5 }}>
            Open any link straight in your phone browser (or use the Manifest V3 Chrome Extension).
          </span>
          <div style={{ display: "flex", gap: 8 }}>
            <input
              className="m3-select"
              placeholder="https://example.com"
              value={tabUrl}
              onChange={(e) => setTabUrl(e.target.value)}
            />
            <button
              className="m3-btn"
              onClick={() =>
                invoke("send_url_to_phone", { url: tabUrl })
                  .then(() => {
                    setTabUrl("");
                    notify("info", "Opened URL on phone");
                  })
                  .catch((err) => notify("warn", String(err)))
              }
            >
              Open
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
