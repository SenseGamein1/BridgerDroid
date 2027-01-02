import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  Activity,
  AlertTriangle,
  AppWindow,
  ArrowLeft,
  Camera,
  CheckCircle2,
  Circle,
  Headphones,
  Keyboard,
  Layers,
  Link2,
  Mic,
  MicOff,
  MonitorSmartphone,
  PictureInPicture2,
  Play,
  Power,
  Send,
  Square,
} from "lucide-react";
import { M3Segmented } from "./BridgerPrimitives";
import { M3Select, M3ToggleChip } from "./M3Controls";
import { extractValidAvcCodec, pickSupportedAvcConfig } from "../utils/h264";
import type { PcScreenStatus, PeerCapabilitiesDto, PeripheralsSnapshotDto, StreamFrameDto } from "../types";

type NotifyFn = (kind: "info" | "warn" | "err", text: string) => void;
type SubTab = "mirror" | "camera" | "audio";

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8;
}

function codecFromSps(bytes: Uint8Array): string | null {
  return extractValidAvcCodec(bytes);
}

function H264OrJpegCanvas({
  frame,
  emptyLabel,
  mirrorX = false,
  mode = "mirror",
  interactive = false,
  phoneSize = [1080, 2400],
  transport,
  rttMs,
  hudVisible = true,
  onToggleHud,
  onInputError,
}: {
  frame: StreamFrameDto | null;
  emptyLabel: string;
  mirrorX?: boolean;
  mode?: "mirror" | "cam";
  interactive?: boolean;
  phoneSize?: [number, number];
  transport?: string;
  rttMs?: number | null;
  hudVisible?: boolean;
  onToggleHud?: () => void;
  onInputError?: (msg: string) => void;
}) {
  const mirrorXRef = useRef(mirrorX);
  mirrorXRef.current = mirrorX;
  const frameBoxRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const pointerDownRef = useRef<{ x: number; y: number; t: number; pointerId: number } | null>(null);
  const lastWheelRef = useRef<number>(0);
  const decoderRef = useRef<VideoDecoder | null>(null);
  const lastSeqRef = useRef<number>(0);
  const lastDimsRef = useRef<string>("");
  const configRef = useRef<Uint8Array | null>(null);
  const codecRef = useRef<string>("avc1.42e01f");
  const swFallbackRef = useRef<boolean>(false);
  const probingRef = useRef<boolean>(false);
  const pendingKeyRef = useRef<{ bytes: Uint8Array; ptsUs: number } | null>(null);
  const waitingKeyRef = useRef<boolean>(true);
  const [jpegSrc, setJpegSrc] = useState<string | null>(null);
  const [streamRes, setStreamRes] = useState<string>("");
  const [streamCodec, setStreamCodec] = useState<string>("");
  const [fps, setFps] = useState<number>(0);
  const [unsupported, setUnsupported] = useState<string | null>(null);
  const fpsTimestampsRef = useRef<number[]>([]);
  const lastFpsPublishRef = useRef<number>(0);

  const recordRenderedFrame = (w: number, h: number, codec: string) => {
    const now = performance.now();
    const arr = fpsTimestampsRef.current;
    arr.push(now);
    while (arr.length > 0 && now - arr[0] > 1000) arr.shift();
    if (now - lastFpsPublishRef.current >= 400) {
      lastFpsPublishRef.current = now;
      setFps(arr.length);
      if (w > 0 && h > 0) setStreamRes(`${w}×${h}`);
      setStreamCodec(codec);
    }
  };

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
    // Always wipe the previous frame/canvas cleanly when stream stops!
    if (!frame || !frame.nal_b64) {
      lastSeqRef.current = 0;
      lastDimsRef.current = "";
      configRef.current = null;
      pendingKeyRef.current = null;
      probingRef.current = false;
      waitingKeyRef.current = true;
      codecRef.current = "avc1.42e01f";
      swFallbackRef.current = false;
      fpsTimestampsRef.current = [];
      setJpegSrc(null);
      setStreamRes("");
      setStreamCodec("");
      setFps(0);
      setUnsupported(null);
      if (decoderRef.current) {
        try {
          decoderRef.current.close();
        } catch {
          // ignore
        }
        decoderRef.current = null;
      }
      const c = canvasRef.current;
      if (c) {
        c.getContext("2d")?.clearRect(0, 0, c.width, c.height);
      }
      return;
    }
    if (!frame.is_config && !frame.is_keyframe && frame.seq === lastSeqRef.current) return;
    lastSeqRef.current = frame.seq;
    const dims = `${frame.width || 0}x${frame.height || 0}`;
    if (frame.width && frame.height && lastDimsRef.current && lastDimsRef.current !== dims && decoderRef.current) {
      try { decoderRef.current.close(); } catch { /* ignore */ }
      decoderRef.current = null;
      waitingKeyRef.current = true;
    }
    if (frame.width && frame.height) lastDimsRef.current = dims;

    let bytes: Uint8Array;
    try {
      bytes = b64ToBytes(frame.nal_b64);
    } catch {
      return;
    }
    if (isJpeg(bytes)) {
      setUnsupported(null);
      setJpegSrc(`data:image/jpeg;base64,${frame.nal_b64}`);
      recordRenderedFrame(frame.width || 0, frame.height || 0, "JPEG");
      return;
    }

    setJpegSrc(null);
    if (frame.is_config || frame.is_keyframe) {
      const detected = codecFromSps(bytes);
      if (detected && detected !== codecRef.current) {
        codecRef.current = detected;
        if (decoderRef.current) {
          try { decoderRef.current.close(); } catch { /* ignore */ }
          decoderRef.current = null;
          waitingKeyRef.current = true;
        }
      }
    }
    if (frame.is_config) {
      configRef.current = bytes;
      return;
    }
    if (typeof VideoDecoder === "undefined") {
      const ua = navigator.userAgent;
      if (ua.includes("Linux")) {
        setUnsupported("WebCodecs unavailable in Linux WebKitGTK. Install GStreamer H.264 plugins — Arch/CachyOS: sudo pacman -S gst-plugins-base gst-plugins-good gst-plugins-bad gst-libav · Debian/Ubuntu: sudo apt install gstreamer1.0-plugins-base gstreamer1.0-plugins-good gstreamer1.0-plugins-bad gstreamer1.0-libav · Fedora: sudo dnf install gstreamer1-plugins-base gstreamer1-plugins-good gstreamer1-plugins-bad-free gstreamer1-libav");
      } else if (ua.includes("Mac")) {
        setUnsupported("WebCodecs VideoDecoder unavailable in this WKWebView runtime.");
      } else {
        setUnsupported("WebCodecs VideoDecoder unavailable in this WebView2 runtime.");
      }
      return;
    }

    if (!decoderRef.current || decoderRef.current.state === "closed") {
      if (frame.is_keyframe) {
        pendingKeyRef.current = { bytes, ptsUs: frame.pts_us || frame.seq * 33333 };
      }
      if (probingRef.current) return;
      probingRef.current = true;
      const targetCodec = codecRef.current;
      const preferSw = swFallbackRef.current;
      pickSupportedAvcConfig(targetCodec, preferSw)
        .then((cfg) => {
          probingRef.current = false;
          if (!canvasRef.current) return;
          if (!cfg) {
            const ua = navigator.userAgent;
            if (ua.includes("Linux")) {
              setUnsupported("No H.264 decoder found in Linux WebKitGTK/GStreamer (appsink / libav missing). Install — Arch/CachyOS: sudo pacman -S gst-plugins-base gst-plugins-good gst-plugins-bad gst-libav · Debian/Ubuntu: sudo apt install gstreamer1.0-plugins-base gstreamer1.0-plugins-good gstreamer1.0-plugins-bad gstreamer1.0-libav · Fedora: sudo dnf install gstreamer1-plugins-base gstreamer1-plugins-good gstreamer1-plugins-bad-free gstreamer1-libav");
            } else if (ua.includes("Mac")) {
              setUnsupported("No supported H.264 decoder found in WKWebView.");
            } else {
              setUnsupported("No supported H.264 decoder found in this WebView2 runtime.");
            }
            return;
          }
          if (decoderRef.current && decoderRef.current.state === "configured") return;
          try {
            const dec = new VideoDecoder({
              output: (vf) => {
                try {
                  const canvas = canvasRef.current;
                  if (canvas) {
                    if (canvas.width !== vf.displayWidth) canvas.width = vf.displayWidth;
                    if (canvas.height !== vf.displayHeight) canvas.height = vf.displayHeight;
                    const ctx = canvas.getContext("2d");
                    if (ctx) {
                      ctx.save();
                      if (mirrorXRef.current) {
                        ctx.translate(canvas.width, 0);
                        ctx.scale(-1, 1);
                      }
                      ctx.drawImage(vf, 0, 0);
                      ctx.restore();
                    }
                  }
                  recordRenderedFrame(vf.displayWidth, vf.displayHeight, "H.264");
                } finally {
                  vf.close();
                }
              },
              error: (e) => {
                setUnsupported(`H.264 decode error: ${e.message}`);
                try {
                  decoderRef.current?.close();
                } catch {
                  // ignore
                }
                decoderRef.current = null;
                swFallbackRef.current = !swFallbackRef.current;
                waitingKeyRef.current = true;
                if (mode === "mirror") invoke("request_mirror_idr").catch(() => {});
              },
            });
            dec.configure(cfg);
            decoderRef.current = dec;
            waitingKeyRef.current = true;
            setUnsupported(null);
            const pk = pendingKeyRef.current;
            pendingKeyRef.current = null;
            if (pk) {
              let chunkData = pk.bytes;
              if (configRef.current && !codecFromSps(pk.bytes)) {
                chunkData = new Uint8Array(configRef.current.length + pk.bytes.length);
                chunkData.set(configRef.current, 0);
                chunkData.set(pk.bytes, configRef.current.length);
              }
              try {
                dec.decode(new EncodedVideoChunk({ type: "key", timestamp: pk.ptsUs, data: chunkData }));
                waitingKeyRef.current = false;
              } catch {
                waitingKeyRef.current = true;
                invoke("request_mirror_idr").catch(() => {});
              }
            } else {
              invoke("request_mirror_idr").catch(() => {});
            }
          } catch (e) {
            setUnsupported(String(e));
          }
        })
        .catch(() => {
          probingRef.current = false;
        });
      return;
    }

    try {
      const dec = decoderRef.current;
      if (dec.state !== "configured") return;
      if (waitingKeyRef.current && !frame.is_keyframe) return;
      // Drop non-keyframe deltas if decoder falls behind to prevent UI freeze
      if (!frame.is_keyframe && dec.decodeQueueSize > 2) return;
      let chunkData = bytes;
      if (frame.is_keyframe && configRef.current && !codecFromSps(bytes)) {
        chunkData = new Uint8Array(configRef.current.length + bytes.length);
        chunkData.set(configRef.current, 0);
        chunkData.set(bytes, configRef.current.length);
      }
      dec.decode(
        new EncodedVideoChunk({
          type: frame.is_keyframe ? "key" : "delta",
          timestamp: frame.pts_us || frame.seq * 33333,
          data: chunkData,
        })
      );
      if (frame.is_keyframe) waitingKeyRef.current = false;
    } catch {
      waitingKeyRef.current = true;
    }
  }, [frame, mirrorX]);

  const getActivePhoneDims = (): [number, number] => {
    const el = jpegSrc !== null ? imgRef.current : canvasRef.current;
    const natW = el instanceof HTMLCanvasElement ? el.width : el?.naturalWidth ?? 0;
    const natH = el instanceof HTMLCanvasElement ? el.height : el?.naturalHeight ?? 0;
    const [pw, ph] = phoneSize;
    if (natW > 0 && natH > 0) {
      const frameLandscape = natW > natH;
      const phoneLandscape = pw > ph;
      if (frameLandscape !== phoneLandscape) return [ph, pw];
    }
    return [pw, ph];
  };

  const mapCoords = (clientX: number, clientY: number): [number, number] | null => {
    const el = jpegSrc !== null ? imgRef.current : canvasRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const [activeW, activeH] = getActivePhoneDims();
    const natW = el instanceof HTMLCanvasElement ? el.width || activeW : el.naturalWidth || activeW;
    const natH = el instanceof HTMLCanvasElement ? el.height || activeH : el.naturalHeight || activeH;
    const scale = Math.min(rect.width / natW, rect.height / natH);
    const drawnW = natW * scale;
    const drawnH = natH * scale;
    const offX = (rect.width - drawnW) / 2;
    const offY = (rect.height - drawnH) / 2;
    const relX = (clientX - rect.left - offX) / drawnW;
    const relY = (clientY - rect.top - offY) / drawnH;
    if (relX < 0 || relX > 1 || relY < 0 || relY > 1) return null;
    return [Math.round(relX * activeW), Math.round(relY * activeH)];
  };

  const dispatchInput = (payload: Record<string, unknown>) => {
    invoke("multi_control_adb_input", payload).catch((e) => {
      onInputError?.(String(e));
    });
  };

  useEffect(() => {
    const el = frameBoxRef.current;
    if (!interactive || !el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const now = Date.now();
      if (now - lastWheelRef.current < 220) return;
      lastWheelRef.current = now;
      const [activeW, activeH] = getActivePhoneDims();
      if (e.ctrlKey) {
        const pt = mapCoords(e.clientX, e.clientY) ?? [Math.round(activeW / 2), Math.round(activeH / 2)];
        dispatchInput({ kind: "pinch", x: pt[0], y: pt[1], keycode: e.deltaY < 0 ? 1 : 0 });
        return;
      }
      const midX = Math.round(activeW / 2);
      const yStart = Math.round(activeH * (e.deltaY > 0 ? 0.7 : 0.3));
      const yEnd = Math.round(activeH * (e.deltaY > 0 ? 0.3 : 0.7));
      dispatchInput({ kind: "swipe", x: midX, y: yStart, x2: midX, y2: yEnd });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [interactive, phoneSize, jpegSrc]);

  const handlePointerDown = (e: React.PointerEvent) => {
    if (!interactive) return;
    if (e.button === 1) {
      e.preventDefault();
      dispatchInput({ kind: "keyevent", keycode: 3 });
      return;
    }
    if (e.button === 2) {
      e.preventDefault();
      dispatchInput({ kind: "keyevent", keycode: 4 });
      return;
    }
    if (e.button !== 0) return;
    const pt = mapCoords(e.clientX, e.clientY);
    if (pt) {
      pointerDownRef.current = { x: pt[0], y: pt[1], t: Date.now(), pointerId: e.pointerId };
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!interactive || !pointerDownRef.current) return;
    const start = pointerDownRef.current;
    pointerDownRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(start.pointerId)) {
        e.currentTarget.releasePointerCapture(start.pointerId);
      }
    } catch {
      // ignore
    }
    const end = mapCoords(e.clientX, e.clientY);
    if (!end) return;
    const dist = Math.hypot(end[0] - start.x, end[1] - start.y);
    if (dist < 28) {
      const heldMs = Date.now() - start.t;
      dispatchInput({ kind: heldMs >= 450 ? "long_press" : "tap", x: start.x, y: start.y });
    } else {
      dispatchInput({ kind: "swipe", x: start.x, y: start.y, x2: end[0], y2: end[1] });
    }
  };

  const clearPointerState = () => {
    pointerDownRef.current = null;
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!interactive) return;
    if (e.key === " " || e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
    }
    if (e.key === "Enter") {
      e.preventDefault();
      dispatchInput({ kind: "keyevent", keycode: 66 });
    } else if (e.key === "Backspace") {
      e.preventDefault();
      dispatchInput({ kind: "keyevent", keycode: 67 });
    } else if (e.key === "Escape") {
      e.preventDefault();
      dispatchInput({ kind: "keyevent", keycode: 4 });
    } else if (e.key === "ArrowUp") {
      dispatchInput({ kind: "keyevent", keycode: 19 });
    } else if (e.key === "ArrowDown") {
      dispatchInput({ kind: "keyevent", keycode: 20 });
    } else if (e.key === "ArrowLeft") {
      dispatchInput({ kind: "keyevent", keycode: 21 });
    } else if (e.key === "ArrowRight") {
      dispatchInput({ kind: "keyevent", keycode: 22 });
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      dispatchInput({ kind: "text", text: e.key });
    }
  };

  if (!frame) {
    return (
      <div className="m3-stream-empty">
        <MonitorSmartphone size={28} style={{ opacity: 0.45 }} />
        <span className="m3-muted">{emptyLabel}</span>
      </div>
    );
  }

  return (
    <div
      ref={frameBoxRef}
      className="m3-stream-frame"
      tabIndex={interactive ? 0 : undefined}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={clearPointerState}
      onContextMenu={interactive ? (e) => e.preventDefault() : undefined}
      onKeyDown={handleKeyDown}
      style={interactive ? { cursor: "pointer" } : undefined}
      title={interactive ? "Click tap · Hold long-press · Right-click Back · Middle-click Home · Scroll / Ctrl+Scroll pinch · Focus to type" : undefined}
    >
      {jpegSrc ? (
        <img
          ref={imgRef}
          src={jpegSrc}
          alt="Live stream"
          draggable={false}
          style={{
            width: "100%",
            maxHeight: "68vh",
            objectFit: "contain",
            borderRadius: 14,
            transform: mirrorX ? "scaleX(-1)" : undefined,
            userSelect: "none",
          }}
        />
      ) : (
        <canvas
          ref={canvasRef}
          style={{ width: "100%", maxHeight: "68vh", objectFit: "contain", borderRadius: 14, background: "#000" }}
        />
      )}
      {(hudVisible || unsupported) && (
        <div className="m3-stream-meta m3-num">
          {unsupported ? (
            unsupported
          ) : (
            [
              streamRes || (frame.width && frame.height ? `${frame.width}×${frame.height}` : `#${frame.seq}`),
              fps > 0 ? `${fps} fps` : null,
              streamCodec || (jpegSrc ? "JPEG" : "H.264"),
              transport || null,
              rttMs != null ? `${rttMs} ms` : null,
            ]
              .filter(Boolean)
              .join(" · ")
          )}
        </div>
      )}
      {onToggleHud && (
        <button
          type="button"
          className="m3-stream-hud-toggle"
          title={hudVisible ? "Hide telemetry HUD" : "Show telemetry HUD"}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onToggleHud();
          }}
        >
          <Activity size={11} /> {hudVisible ? "HUD" : "HUD Off"}
        </button>
      )}
    </div>
  );
}

export function MirrorPeripheralsView({
  notify,
  multiControlActive,
  onToggleMultiControl,
  transport,
  rttMs,
  peerCaps,
  adbAttached,
  onOpenSetup,
}: {
  notify: NotifyFn;
  multiControlActive: boolean;
  onToggleMultiControl: () => void;
  transport?: string;
  rttMs?: number | null;
  peerCaps?: PeerCapabilitiesDto | null;
  adbAttached?: boolean;
  onOpenSetup?: () => void;
}) {
  const [subTab, setSubTab] = useState<SubTab>("mirror");
  const [showHud, setShowHud] = useState(true);
  const [snap, setSnap] = useState<PeripheralsSnapshotDto | null>(null);
  const [mirrorPreset, setMirrorPreset] = useState<"light" | "balanced" | "crisp">("balanced");
  const [phoneSize, setPhoneSize] = useState<[number, number]>([1080, 2400]);
  const [mirrorInputErr, setMirrorInputErr] = useState<string | null>(null);
  const [mirrorKbdOpen, setMirrorKbdOpen] = useState(false);
  const [mirrorKbdText, setMirrorKbdText] = useState("");
  const [screenOff, setScreenOff] = useState(true);
  const [forwardAudio, setForwardAudio] = useState(true);
  const [launchPkg, setLaunchPkg] = useState("com.whatsapp");

  const [camLens, setCamLens] = useState("front");
  const [camRes, setCamRes] = useState("720");
  const [camFps, setCamFps] = useState(20);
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
  const [pcScreen, setPcScreen] = useState<PcScreenStatus | null>(null);
  const [pcScreenRes, setPcScreenRes] = useState(1280);
  const [pcScreenFps, setPcScreenFps] = useState(15);
  const [pcScreenTouch, setPcScreenTouch] = useState(true);

  const load = (includeFrames = false) => {
    invoke<PeripheralsSnapshotDto>("get_peripherals_snapshot", { forceRefresh: false, includeFrames })
      .then((next) => {
        setSnap(next);
        if (includeFrames) {
          if (next.latest_mirror_config) setLiveMirrorFrame(next.latest_mirror_config);
          if (next.latest_mirror_frame) setLiveMirrorFrame(next.latest_mirror_frame);
          if (next.latest_camera_frame) setLiveCamFrame(next.latest_camera_frame);
        }
      })
      .catch(() => {});
    invoke<PcScreenStatus>("get_pc_screen_status").then(setPcScreen).catch(() => {});
  };

  const [liveMirrorFrame, setLiveMirrorFrame] = useState<StreamFrameDto | null>(null);
  const [liveCamFrame, setLiveCamFrame] = useState<StreamFrameDto | null>(null);
  const remoteCamSyncRef = useRef(false);

  useEffect(() => {
    load(true);
    invoke<[number, number] | null>("get_phone_screen_size")
      .then((sz) => {
        if (sz && sz[0] > 100 && sz[1] > 100) setPhoneSize(sz);
      })
      .catch(() => {});
    const id = window.setInterval(() => load(false), 950);
    const unMirror = listen<StreamFrameDto>("bridgerdroid-mirror-frame", (ev) => {
      setLiveMirrorFrame(ev.payload);
    });
    const unCam = listen<StreamFrameDto>("bridgerdroid-camera-frame", (ev) => {
      setLiveCamFrame(ev.payload);
    });
    const unCamState = listen<{
      active?: boolean;
      lens?: string;
      zoom?: number;
      filter?: string;
      torch?: boolean;
      fps?: number;
      width?: number;
    }>("bridgerdroid-camera-state", (ev) => {
      const s = ev.payload;
      if (!s) return;
      remoteCamSyncRef.current = true;
      if (typeof s.lens === "string" && s.lens) setCamLens(s.lens);
      if (typeof s.zoom === "number" && s.zoom >= 1) setCamZoom(Number(s.zoom.toFixed(1)));
      if (typeof s.filter === "string" && s.filter) setCamFilter(s.filter);
      if (typeof s.torch === "boolean") setCamTorch(s.torch);
      if (typeof s.fps === "number" && s.fps >= 10) setCamFps(s.fps);
      if (typeof s.width === "number") {
        setCamRes(s.width <= 640 ? "480" : s.width >= 1600 ? "1080" : "720");
      }
      if (typeof s.active === "boolean" && !s.active) setLiveCamFrame(null);
      window.setTimeout(() => {
        remoteCamSyncRef.current = false;
      }, 150);
    });
    return () => {
      window.clearInterval(id);
      unMirror.then((fn) => fn()).catch(() => {});
      unCam.then((fn) => fn()).catch(() => {});
      unCamState.then((fn) => fn()).catch(() => {});
    };
  }, []);

  const prevWebcamActiveRef = useRef<boolean>(false);
  // Push live zoom / filter / lens / torch / fps / resolution changes (NOT on initial webcam_active flip, which already called start!).
  useEffect(() => {
    const isActive = Boolean(snap?.webcam_active);
    const wasActive = prevWebcamActiveRef.current;
    prevWebcamActiveRef.current = isActive;
    if (!isActive || !wasActive || remoteCamSyncRef.current) return;
    const dims = camRes === "480" ? [640, 480] : camRes === "1080" ? [1920, 1080] : [1280, 720];
    const timer = window.setTimeout(() => {
      invoke("control_virtual_camera", {
        start: true,
        lens: camLens,
        width: dims[0],
        height: dims[1],
        fps: camFps,
        torch: camTorch,
        rotationDeg: 0,
        mirrorHorizontal: camMirror,
        zoomRatio: camZoom,
        filter: camFilter,
      }).catch(() => {});
    }, 80);
    return () => window.clearTimeout(timer);
  }, [snap?.webcam_active, camLens, camRes, camFps, camTorch, camMirror, camZoom, camFilter]);

  const mirrorErrTimerRef = useRef<number | null>(null);
  const showMirrorErr = (msg: string) => {
    setMirrorInputErr(msg);
    if (mirrorErrTimerRef.current !== null) window.clearTimeout(mirrorErrTimerRef.current);
    mirrorErrTimerRef.current = window.setTimeout(() => {
      setMirrorInputErr(null);
      mirrorErrTimerRef.current = null;
    }, 5500);
  };

  useEffect(() => {
    if (snap?.mirroring_active) {
      invoke<[number, number] | null>("get_phone_screen_size")
        .then((sz) => {
          if (sz && sz[0] > 100 && sz[1] > 100) setPhoneSize(sz);
        })
        .catch(() => {});
    }
    if (subTab === "mirror" && snap?.mirroring_active) {
      invoke("request_mirror_idr").catch(() => {});
    }
  }, [subTab, snap?.mirroring_active]);

  const presetParams =
    mirrorPreset === "light"
      ? { maxDimension: 540, maxFps: 30, bitrateBps: 3_500_000 }
      : mirrorPreset === "balanced"
      ? { maxDimension: 720, maxFps: 60, bitrateBps: 6_000_000 }
      : { maxDimension: 1080, maxFps: 60, bitrateBps: 12_000_000 };

  const sendMirrorInput = (payload: Record<string, unknown>) => {
    setMirrorInputErr(null);
    invoke("multi_control_adb_input", payload).catch((e) => showMirrorErr(String(e)));
  };

  const camDims = camRes === "480" ? [640, 480] : camRes === "1080" ? [1920, 1080] : [1280, 720];
  const headsetOn = Boolean(snap?.audio_relay.active && snap?.mic.active);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* Clean top segmented view switcher — Screen Mirroring front-and-center */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <M3Segmented
          value={subTab}
          onChange={setSubTab}
          options={[
            { value: "mirror", label: "Screen Mirroring" },
            { value: "camera", label: "Virtual Camera" },
            { value: "audio", label: "Mic & Wireless Headset" },
          ]}
        />
        <div className="m3-chips" style={{ flexWrap: "wrap" }}>
          <span className={`m3-mini-tag ${snap?.mirroring_active ? "ok" : ""}`}>
            {snap?.mirroring_active ? "Mirror Live" : "Mirror Idle"}
          </span>
          <span className={`m3-mini-tag ${snap?.webcam_active ? "ok" : ""}`}>
            {snap?.webcam_active ? "Cam Live" : "Cam Ready"}
          </span>
          <span className={`m3-mini-tag ${headsetOn ? "ok" : ""}`}>
            {headsetOn ? "Headset Active" : snap?.mic.active ? "Mic Live" : "Audio Idle"}
          </span>
        </div>
      </div>

      {/* === SCREEN MIRRORING TAB === */}
      {subTab === "mirror" && (
        <>
          <div className="m3-card">
            <div className="m3-card-head" style={{ flexWrap: "wrap" }}>
              <div>
                <h2 className="m3-title">
                  <MonitorSmartphone size={17} /> Hardware Screen Mirroring
                </h2>
                <span className="m3-muted" style={{ fontSize: 12 }}>
                  Low-latency H.264 stream with adaptive QoS pacing and GPU WebCodecs decoding.
                </span>
              </div>
              <M3Segmented
                value={mirrorPreset}
                onChange={setMirrorPreset}
                options={[
                  { value: "light", label: "540p Lite" },
                  { value: "balanced", label: "720p" },
                  { value: "crisp", label: "1080p Crisp" },
                ]}
              />
            </div>

            <div className="m3-chips" style={{ flexWrap: "wrap" }}>
              <M3ToggleChip checked={screenOff} onChange={setScreenOff} label="AMOLED Screen-Off" />
              <M3ToggleChip checked={forwardAudio} onChange={setForwardAudio} label="Forward Phone Audio" />
              <button
                className={`m3-btn ${snap?.mirroring_active ? "danger" : ""}`}
                onClick={async () => {
                  const stopping = Boolean(snap?.mirroring_active);
                  // Auto-negotiate JPEG compatibility stream when WebCodecs H.264 is absent (Linux WebKitGTK / macOS WKWebView).
                  let codec = "h264";
                  if (!stopping) {
                    const avcOk = await pickSupportedAvcConfig(null, false).then(Boolean).catch(() => false);
                    if (!avcOk) {
                      codec = "jpeg";
                    }
                  } else {
                    setLiveMirrorFrame(null);
                  }
                  invoke("control_screen_mirror", {
                    start: !stopping,
                    ...presetParams,
                    screenOff,
                    forwardAudio,
                    codec,
                  })
                    .then(() =>
                      notify(
                        "info",
                        stopping
                          ? "Stopped screen mirroring"
                          : codec === "jpeg"
                            ? "Compatibility JPEG stream requested — approve screen capture on your phone"
                            : "Approve screen capture prompt on your phone to start mirroring"
                      )
                    )
                    .catch((e) => notify("warn", String(e)))
                }}
              >
                {snap?.mirroring_active ? <Square size={13} /> : <Play size={13} />}
                {snap?.mirroring_active ? " Stop Mirroring" : " Start Mirroring"}
              </button>
              <button
                className="m3-btn tonal"
                onClick={() => invoke("open_pip_window", { mode: "mirror" }).catch((e) => notify("warn", String(e)))}
              >
                <PictureInPicture2 size={13} /> Pop-Out PiP
              </button>
            </div>

            {snap?.mirroring_active && !adbAttached && peerCaps && !peerCaps.accessibility_enabled && (
              <div className="m3-banner warn" style={{ justifyContent: "space-between", gap: 10, flexWrap: "wrap", fontSize: 12 }}>
                <span>
                  <AlertTriangle size={13} style={{ verticalAlign: "middle", marginRight: 6 }} />
                  {peerCaps.edition === "standard"
                    ? "Phone is on Standard Edition with no ADB connected — view-only mirroring active. Connect USB or Wireless ADB to tap & type."
                    : "Wireless touch/keyboard control needs either ADB (USB/Wireless) or Android Accessibility enabled in BridgerDroid's Health tab."}
                </span>
                {onOpenSetup && (
                  <button className="m3-btn tonal" style={{ padding: "4px 10px", fontSize: 11.5 }} onClick={onOpenSetup}>
                    Pair Wireless ADB
                  </button>
                )}
              </div>
            )}

            <H264OrJpegCanvas
              frame={snap?.mirroring_active ? (liveMirrorFrame ?? snap.latest_mirror_frame) : null}
              emptyLabel="Tap Start Mirroring, then accept Android's capture prompt on your phone."
              interactive={Boolean(snap?.mirroring_active)}
              phoneSize={phoneSize}
              transport={transport}
              rttMs={rttMs}
              hudVisible={showHud}
              onToggleHud={() => setShowHud((v) => !v)}
              onInputError={showMirrorErr}
            />

            {snap?.mirroring_active && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div className="m3-chips" style={{ flexWrap: "wrap", alignItems: "center" }}>
                  <button className="m3-btn tonal" title="Back (or right-click preview)" onClick={() => sendMirrorInput({ kind: "keyevent", keycode: 4 })}>
                    <ArrowLeft size={13} /> Back
                  </button>
                  <button className="m3-btn tonal" title="Home (or middle-click preview)" onClick={() => sendMirrorInput({ kind: "keyevent", keycode: 3 })}>
                    <Circle size={11} /> Home
                  </button>
                  <button className="m3-btn tonal" title="Recents" onClick={() => sendMirrorInput({ kind: "keyevent", keycode: 187 })}>
                    <Layers size={13} /> Recents
                  </button>
                  <button
                    className={`m3-btn ${mirrorKbdOpen ? "" : "tonal"}`}
                    title="Type text on phone"
                    onClick={() => setMirrorKbdOpen((v) => !v)}
                  >
                    <Keyboard size={13} /> Type
                  </button>
                  <button className="m3-btn tonal" title="Lock / Wake (Wake requires ADB; wireless locks screen)" onClick={() => sendMirrorInput({ kind: "keyevent", keycode: 26 })}>
                    <Power size={13} /> Lock / Power
                  </button>
                  <span className="m3-muted" style={{ fontSize: 11.5 }}>
                    Click tap · Hold long-press · Right-click Back · Ctrl+Scroll pinch · Focus to type
                  </span>
                </div>

                {mirrorKbdOpen && (
                  <div style={{ display: "flex", gap: 8 }}>
                    <input
                      autoFocus
                      className="m3-select"
                      style={{ flex: 1 }}
                      value={mirrorKbdText}
                      onChange={(e) => setMirrorKbdText(e.target.value)}
                      placeholder="Type text & press Enter…"
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && mirrorKbdText) {
                          sendMirrorInput({ kind: "text", text: mirrorKbdText });
                          setMirrorKbdText("");
                        } else if (e.key === "Escape") {
                          setMirrorKbdOpen(false);
                        }
                      }}
                    />
                    <button
                      className="m3-btn"
                      onClick={() => {
                        if (!mirrorKbdText) return;
                        sendMirrorInput({ kind: "text", text: mirrorKbdText });
                        setMirrorKbdText("");
                      }}
                    >
                      <Send size={13} /> Send
                    </button>
                  </div>
                )}

                {mirrorInputErr && (
                  <div
                    className="m3-mini-tag warn"
                    style={{ padding: "6px 10px", fontSize: 11.5, display: "flex", alignItems: "center", gap: 6, width: "fit-content" }}
                  >
                    <AlertTriangle size={12} /> {mirrorInputErr}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="m3-card">
            <div className="m3-card-head" style={{ flexWrap: "wrap" }}>
              <div>
                <h2 className="m3-title">
                  <MonitorSmartphone size={17} /> PC Second Screen
                </h2>
                <span className="m3-muted" style={{ fontSize: 12 }}>
                  Zero-driver live stream of your Windows screen to any phone, tablet, or iPad browser over LAN/USB with touch-to-click.
                </span>
              </div>
              <span className={`m3-mini-tag ${pcScreen?.running ? "ok" : ""}`}>
                {pcScreen?.running ? `LIVE · ${pcScreen.active_viewers} viewer(s)` : "Off"}
              </span>
            </div>
            <div className="m3-chips" style={{ flexWrap: "wrap", alignItems: "center" }}>
              <M3Segmented
                value={pcScreenRes}
                onChange={setPcScreenRes}
                options={[
                  { value: 960, label: "540p" },
                  { value: 1280, label: "720p" },
                  { value: 1600, label: "900p" },
                ]}
              />
              <M3Segmented
                value={pcScreenFps}
                onChange={setPcScreenFps}
                options={[
                  { value: 10, label: "10 fps" },
                  { value: 15, label: "15 fps" },
                  { value: 20, label: "20 fps" },
                ]}
              />
              <M3ToggleChip checked={pcScreenTouch} onChange={setPcScreenTouch} label="Touch Click" />
              <button
                className={`m3-btn ${pcScreen?.running ? "danger" : ""}`}
                onClick={() =>
                  (pcScreen?.running
                    ? invoke("stop_pc_screen")
                    : invoke<PcScreenStatus>("start_pc_screen", {
                        maxWidth: pcScreenRes,
                        fps: pcScreenFps,
                        quality: 72,
                        allowTouchInput: pcScreenTouch,
                        beamToPhone: false,
                      }))
                    .then(() => {
                      load(false);
                      notify("info", pcScreen?.running ? "Stopped PC Second Screen" : "PC Second Screen live — scan QR or beam to phone!");
                    })
                    .catch((e) => notify("warn", String(e)))
                }
              >
                {pcScreen?.running ? <Square size={13} /> : <Play size={13} />}
                {pcScreen?.running ? " Stop Stream" : " Start PC Screen"}
              </button>
              <button
                className="m3-btn tonal"
                onClick={() =>
                  invoke<PcScreenStatus>("start_pc_screen", {
                    maxWidth: pcScreenRes,
                    fps: pcScreenFps,
                    quality: 72,
                    allowTouchInput: pcScreenTouch,
                    beamToPhone: true,
                  })
                    .then((st) => {
                      setPcScreen(st);
                      notify("info", "Beamed PC Second Screen link straight to your phone!");
                    })
                    .catch((e) => notify("warn", String(e)))
                }
              >
                <Send size={13} /> Beam to Phone
              </button>
            </div>
            {pcScreen?.running && pcScreen.qr_svg && (
              <div className="m3-qr-layout">
                <div className="m3-qr-frame" style={{ width: 172, height: 172, padding: 12 }} dangerouslySetInnerHTML={{ __html: pcScreen.qr_svg }} />
                <div style={{ flex: 1, minWidth: 180 }}>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>Open on Phone / Tablet / iPad</div>
                  <div className="m3-mono m3-muted" style={{ wordBreak: "break-all", fontSize: 11.5, marginTop: 4 }}>{pcScreen.url}</div>
                  {pcScreen.usb_url && (
                    <div className="m3-mono m3-muted" style={{ wordBreak: "break-all", fontSize: 11, marginTop: 4 }}>
                      USB tunnel: {pcScreen.usb_url}
                    </div>
                  )}
                  <div className="m3-muted m3-num" style={{ fontSize: 11.5, marginTop: 6 }}>
                    Frames served: {pcScreen.frames_served}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="m3-bento">
            <div className="m3-card">
              <div className="m3-card-head">
                <h2 className="m3-title">
                  <AppWindow size={17} /> Single-App Window Launch
                </h2>
                <span className="m3-mini-tag accent">PiP Mode</span>
              </div>
              <span className="m3-muted" style={{ fontSize: 12.5 }}>
                Launch any Android app directly into a floating corner window over USB ADB (or graceful screen-mirror fallback on Wi-Fi).
              </span>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  className="m3-select"
                  value={launchPkg}
                  onChange={(e) => setLaunchPkg(e.target.value)}
                  placeholder="com.whatsapp"
                />
                <button
                  className="m3-btn"
                  onClick={() =>
                    invoke<string>("launch_phone_app_window", { packageName: launchPkg })
                      .then((m) => notify("info", m))
                      .catch((e) => notify("warn", String(e)))
                  }
                >
                  Launch
                </button>
              </div>
              <div className="m3-chips" style={{ flexWrap: "wrap" }}>
                {[
                  ["WhatsApp", "com.whatsapp"],
                  ["Auth", "com.google.android.apps.authenticator2"],
                  ["Termux", "com.termux"],
                ].map(([label, pkg]) => (
                  <button key={pkg} className="m3-swatch" style={{ fontSize: 11.5 }} onClick={() => setLaunchPkg(pkg)}>
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="m3-card">
              <div className="m3-card-head" style={{ gap: 10 }}>
                <div style={{ minWidth: 0 }}>
                  <h2 className="m3-title">
                    <Keyboard size={17} /> Multi Control
                  </h2>
                  <span className="m3-muted" style={{ fontSize: 11.5 }}>PC keyboard &amp; mouse → Phone</span>
                </div>
                <button
                  className={`m3-btn ${multiControlActive ? "danger" : "tonal"}`}
                  style={{ flexShrink: 0 }}
                  onClick={onToggleMultiControl}
                >
                  {multiControlActive ? "Stop (Ctrl+Alt+P)" : "Activate (Ctrl+Alt+P)"}
                </button>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  className="m3-select"
                  placeholder="Type text onto phone…"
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
                <button className="m3-btn outlined" onClick={() => invoke("multi_control_adb_input", { kind: "keyevent", keycode: 26 })}>Wake</button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* === VIRTUAL CAMERA TAB === */}
      {subTab === "camera" && (
        <div className="m3-card">
          <div className="m3-card-head" style={{ flexWrap: "wrap" }}>
            <h2 className="m3-title">
              <Camera size={17} /> Windows Virtual Camera
            </h2>
            <div className="m3-chips" style={{ flexWrap: "wrap" }}>
              <span className={`m3-mini-tag ${snap?.vcam.session_active ? "ok" : snap?.vcam.dll_built ? "accent" : "warn"}`}>
                {snap?.vcam.session_active ? "LIVE in Windows" : snap?.vcam.dll_registered ? "COM Ready" : snap?.vcam.dll_built ? "DLL Ready" : "Missing DLL"}
              </span>
              <span className="m3-mini-tag m3-num">{snap?.vcam.frames_written ?? 0} frames</span>
            </div>
          </div>

          <div className="m3-muted" style={{ fontSize: 12.5 }}>
            {snap?.vcam.status_msg || "Checking Windows Virtual Camera driver…"}
          </div>
          {snap?.vcam.session_error && (
            <div className="m3-banner err" style={{ padding: "10px 14px", fontSize: 12.5, justifyContent: "flex-start", gap: 10 }}>
              <AlertTriangle size={15} style={{ flexShrink: 0 }} />
              <span>{snap.vcam.session_error}</span>
            </div>
          )}

          <div className="m3-fields-row" style={{ alignItems: "flex-end", flexWrap: "wrap", gap: 14 }}>
            <div className="m3-field" style={{ flex: "1 1 140px", maxWidth: 165 }}>
              <label>Lens</label>
              <M3Select
                value={camLens}
                onChange={setCamLens}
                options={[
                  { value: "front", label: "Front Selfie" },
                  { value: "back", label: "Rear Main" },
                  { value: "ultrawide", label: "Ultrawide" },
                ]}
              />
            </div>
            <div className="m3-field" style={{ flex: "0 0 auto" }}>
              <label>Resolution</label>
              <M3Segmented
                value={camRes}
                onChange={setCamRes}
                options={[
                  { value: "480", label: "480p" },
                  { value: "720", label: "720p" },
                  { value: "1080", label: "1080p" },
                ]}
              />
            </div>
            <div className="m3-field" style={{ flex: "0 0 auto" }}>
              <label>Frame Rate</label>
              <M3Segmented
                value={camFps}
                onChange={setCamFps}
                options={[
                  { value: 15, label: "15 fps" },
                  { value: 20, label: "20 fps" },
                  { value: 24, label: "24 fps" },
                ]}
              />
            </div>
            <div className="m3-field" style={{ flex: "1 1 130px", maxWidth: 155 }}>
              <label>Color Filter</label>
              <M3Select
                value={camFilter}
                onChange={setCamFilter}
                options={[
                  { value: "none", label: "Natural" },
                  { value: "warm", label: "Warm" },
                  { value: "cool", label: "Cool" },
                  { value: "bw", label: "B&W" },
                  { value: "vivid", label: "Vivid" },
                  { value: "cinema", label: "Cinema" },
                ]}
              />
            </div>
          </div>

          <div className="m3-field" style={{ maxWidth: 360 }}>
            <label>Zoom ({camZoom.toFixed(1)}×)</label>
            <input type="range" className="m3-range" min={1} max={5} step={0.1} value={camZoom} onChange={(e) => setCamZoom(Number(e.target.value))} />
          </div>

          <div className="m3-chips" style={{ flexWrap: "wrap" }}>
            <M3ToggleChip checked={camTorch} onChange={setCamTorch} label="Torch" />
            <M3ToggleChip checked={camMirror} onChange={setCamMirror} label="Mirror Flip" />
            {snap?.vcam.dll_built && (
              <button
                className="m3-btn outlined"
                onClick={() =>
                  invoke<string>("register_vcam_dll")
                    .then((m) => notify("info", m))
                    .catch((e) => notify("warn", String(e)))
                }
              >
                {snap?.vcam.dll_registered ? "Re-register Virtual Camera" : "Register Virtual Camera"}
              </button>
            )}
            <button
              className={`m3-btn ${snap?.webcam_active ? "danger" : ""}`}
              disabled={!snap?.webcam_active && (!snap?.vcam.dll_built || !snap?.vcam.dll_registered)}
              title={!snap?.webcam_active && !snap?.vcam.dll_built ? "Virtual camera DLL missing" : !snap?.webcam_active && !snap?.vcam.dll_registered ? "Click Register Virtual Camera first" : undefined}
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
            >
              <PictureInPicture2 size={13} /> Pop-Out PiP
            </button>
          </div>

          <H264OrJpegCanvas
            frame={snap?.webcam_active ? (liveCamFrame ?? snap.latest_camera_frame) : null}
            emptyLabel="Start Virtual Camera to preview live video before joining Zoom, Discord, or Meet."
            mirrorX={camMirror}
            transport={transport}
            rttMs={rttMs}
            hudVisible={showHud}
            onToggleHud={() => setShowHud((v) => !v)}
          />
        </div>
      )}

      {/* === MIC & WIRELESS HEADSET TAB === */}
      {subTab === "audio" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {/* 1-Tap Wireless Headset Mode */}
          <div className={`m3-card ${headsetOn ? "hero-connected" : "tonal"}`}>
            <div className="m3-card-head" style={{ flexWrap: "wrap" }}>
              <div>
                <h2 className="m3-title">
                  <Headphones size={18} /> 1-Tap Wireless Headset Mode
                </h2>
                <span className="m3-muted" style={{ fontSize: 12.5, opacity: 0.9 }}>
                  Plug wired earphones into your phone to hear PC audio AND talk back via RNNoise Mic — with acoustic echo guard enabled.
                </span>
              </div>
              <button
                className={`m3-btn ${headsetOn ? "danger" : ""}`}
                onClick={() =>
                  invoke("set_wireless_headset_mode", { start: !headsetOn })
                    .then(() => {
                      load(false);
                      notify(
                        "info",
                        headsetOn
                          ? "Stopped Wireless Headset Mode"
                          : "Wireless Headset Mode ON — keep earphones plugged into phone to avoid echo!"
                      );
                    })
                    .catch((e) => notify("warn", String(e)))
                }
              >
                {headsetOn ? "Stop Headset Mode" : "Start Headset Mode"}
              </button>
            </div>
          </div>

          <div className="m3-bento">
            <div className="m3-card">
              <div className="m3-card-head" style={{ flexWrap: "wrap" }}>
                <h2 className="m3-title">
                  {snap?.mic.active ? <Mic size={17} /> : <MicOff size={17} />} Virtual PC Microphone
                </h2>
                <div className="m3-chips">
                  <span className={`m3-mini-tag ${snap?.mic.virtual_cable_name ? "ok" : "warn"}`}>
                    {snap?.mic.virtual_cable_name ? "VB-Cable Ready" : "No Virtual Cable"}
                  </span>
                  <span className="m3-mini-tag m3-num">
                    {Math.round(snap?.mic.vu_level_pct ?? 0)}% · {snap?.mic.sample_rate_hz ?? 48000} Hz
                  </span>
                </div>
              </div>

              <div className="m3-card tonal" style={{ padding: 12, gap: 6, fontSize: 12.5 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  {snap?.mic.virtual_cable_name ? (
                    <CheckCircle2 size={14} style={{ color: "var(--md-ok-text)" }} />
                  ) : (
                    <AlertTriangle size={14} style={{ color: "var(--md-warn-text)" }} />
                  )}
                  <span>
                    {snap?.mic.virtual_cable_name
                      ? `Routing cleanly into "${snap.mic.virtual_cable_name}" — pick "${snap.mic.virtual_mic_input_name || "CABLE Output"}" in Discord/Zoom.`
                      : "Install free VB-Cable so Windows apps see a dedicated phone microphone."}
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
                      className="m3-btn outlined"
                      style={{ padding: "6px 12px", fontSize: 12 }}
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

              <div className="m3-fields-row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
                <div className="m3-field">
                  <label>Output Route</label>
                  <M3Select
                    value={snap?.mic.route_target ?? "auto"}
                    onChange={(v) => invoke("set_mic_route_target", { target: String(v) }).then(() => load(false))}
                    options={[
                      { value: "auto", label: "Auto (VB-Cable)" },
                      { value: "virtual_cable", label: "Virtual Cable Only" },
                      { value: "speakers", label: "Default Speakers" },
                      ...(snap?.mic.waveout_devices ?? []).map((dev) => ({ value: dev, label: dev })),
                    ]}
                  />
                </div>
                <div className="m3-field" style={{ maxWidth: 180 }}>
                  <label>Sample Rate</label>
                  <M3Segmented
                    value={micSr}
                    onChange={setMicSr}
                    options={[
                      { value: 16000, label: "16 kHz" },
                      { value: 48000, label: "48 kHz" },
                    ]}
                  />
                </div>
              </div>

              <div className="m3-chips" style={{ flexWrap: "wrap" }}>
                <M3ToggleChip
                  checked={snap?.mic.noise_suppress ?? true}
                  onChange={(v) => invoke("set_mic_noise_suppress", { enabled: v }).then(() => load(false))}
                  label="RNNoise Cancellation"
                />
                <M3ToggleChip
                  checked={snap?.mic.monitor_enabled ?? false}
                  onChange={(v) => invoke("set_mic_monitor", { enabled: v }).then(() => load(false))}
                  label="Monitor Speakers"
                />
                <M3ToggleChip checked={micMuted} onChange={setMicMuted} label="Mute" />
              </div>

              <div className="m3-row" style={{ padding: 0 }}>
                <span className="m3-muted m3-num" style={{ fontSize: 12 }}>Mic Gain ({micGain.toFixed(1)}×)</span>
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
                <span className="m3-mini-tag m3-num">{snap?.mic.packets_received ?? 0} pkts</span>
              </div>
            </div>

            <div className="m3-card">
              <div className="m3-card-head">
                <h2 className="m3-title">
                  <Headphones size={17} /> PC Audio → Phone
                </h2>
                <span className={`m3-mini-tag ${snap?.audio_relay.active ? "ok" : ""}`}>
                  {snap?.audio_relay.active ? "Streaming" : "Idle"}
                </span>
              </div>
              <span className="m3-muted" style={{ fontSize: 12.5 }}>
                Streams Windows system audio via WASAPI Loopback straight to your phone headphones.
              </span>
              <div className="m3-chips" style={{ flexWrap: "wrap" }}>
                <button
                  className={`m3-btn ${snap?.audio_relay.active ? "danger" : "tonal"}`}
                  onClick={() =>
                    invoke("set_audio_relay", { start: !snap?.audio_relay.active, sampleRate: 48000 })
                      .then(() => notify("info", snap?.audio_relay.active ? "Stopped AudioRelay" : "Streaming PC audio to phone"))
                      .catch((e) => notify("warn", String(e)))
                  }
                >
                  {snap?.audio_relay.active ? "Stop AudioRelay" : "Start AudioRelay"}
                </button>
                <span className="m3-mini-tag m3-num">{snap?.audio_relay.packets_sent ?? 0} pkts</span>
              </div>

              <div style={{ borderTop: "1px solid color-mix(in srgb, var(--md-outline) 26%, transparent)", paddingTop: 12, marginTop: 6 }}>
                <h3 className="m3-title" style={{ fontSize: 14, marginBottom: 6 }}>
                  <Link2 size={15} /> Instant Tab Handoff
                </h3>
                <div style={{ display: "flex", gap: 8 }}>
                  <input
                    className="m3-select"
                    placeholder="https://youtube.com/watch?v=...&t=120"
                    value={tabUrl}
                    onChange={(e) => setTabUrl(e.target.value)}
                  />
                  <button
                    className="m3-btn tonal"
                    onClick={() =>
                      invoke("send_url_to_phone", { url: tabUrl })
                        .then(() => {
                          setTabUrl("");
                          notify("info", "Opened URL on phone (timestamps preserved)");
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
        </div>
      )}
    </div>
  );
}
