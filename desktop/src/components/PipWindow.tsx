import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  ArrowLeft,
  Circle,
  ExternalLink,
  GripHorizontal,
  Keyboard,
  Layers,
  Power,
  X,
} from "lucide-react";
import { extractValidAvcCodec, pickSupportedAvcConfig } from "../utils/h264";
import type { PeripheralsSnapshotDto, StreamFrameDto } from "../types";

function isImageB64(b64: string): boolean {
  return b64.startsWith("/9j/") || b64.startsWith("iVBOR") || b64.startsWith("UklG");
}

function imageMimeFromB64(b64: string): string {
  if (b64.startsWith("iVBOR")) return "image/png";
  if (b64.startsWith("UklG")) return "image/webp";
  return "image/jpeg";
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function codecFromSps(bytes: Uint8Array): string | null {
  return extractValidAvcCodec(bytes);
}

function containsSps(bytes: Uint8Array): boolean {
  return extractValidAvcCodec(bytes) !== null;
}

export function PipWindow() {
  const mode = window.location.search.includes("pip=cam") ? "cam" : "mirror";
  const [jpegSrc, setJpegSrc] = useState<string | null>(null);
  const [hasDecoded, setHasDecoded] = useState(false);
  const [streamInfo, setStreamInfo] = useState("");
  const [inputErr, setInputErr] = useState<string | null>(null);
  const [kbdOpen, setKbdOpen] = useState(false);
  const [kbdText, setKbdText] = useState("");
  const [phoneSize, setPhoneSize] = useState<[number, number]>([1080, 2400]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const decoderRef = useRef<VideoDecoder | null>(null);
  const configRef = useRef<Uint8Array | null>(null);
  const codecRef = useRef<string>("avc1.42e01f");
  const swFallbackRef = useRef<boolean>(false);
  const probingRef = useRef<boolean>(false);
  const pendingKeyRef = useRef<{ bytes: Uint8Array; ptsUs: number; seq: number } | null>(null);
  const lastDimsRef = useRef<string>("");
  const lastInfoRef = useRef<string>("");
  const lastSeq = useRef(0);
  const hasDecodedRef = useRef(false);
  const lastDecodedAtRef = useRef(Date.now());
  const waitingForKeyRef = useRef(true);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const lastWheelRef = useRef(0);
  const errTimerRef = useRef<number | null>(null);
  const pointerDownRef = useRef<{ x: number; y: number; t: number; pointerId: number } | null>(null);

  const feedFrame = useCallback(
    (incoming: StreamFrameDto) => {
      if (!incoming || !incoming.nal_b64) return;
      if (isImageB64(incoming.nal_b64)) {
        setHasDecoded(true);
        hasDecodedRef.current = true;
        lastDecodedAtRef.current = Date.now();
        setJpegSrc(`data:${imageMimeFromB64(incoming.nal_b64)};base64,${incoming.nal_b64}`);
        const nextInfo = `${incoming.width || "?"}×${incoming.height || "?"} · Live`;
        if (lastInfoRef.current !== nextInfo) {
          lastInfoRef.current = nextInfo;
          setStreamInfo(nextInfo);
        }
        return;
      }

      let bytes: Uint8Array;
      try {
        bytes = b64ToBytes(incoming.nal_b64);
      } catch {
        return;
      }
      if (incoming.is_config || incoming.is_keyframe) {
        const detectedCodec = codecFromSps(bytes);
        if (detectedCodec && detectedCodec !== codecRef.current) {
          codecRef.current = detectedCodec;
          if (decoderRef.current) {
            try {
              decoderRef.current.close();
            } catch {
              // ignore
            }
            decoderRef.current = null;
            waitingForKeyRef.current = true;
          }
        }
      }
      if (incoming.is_config) {
        configRef.current = bytes;
        return;
      }
      if (typeof VideoDecoder === "undefined") {
        setStreamInfo("WebCodecs unavailable");
        return;
      }
      setJpegSrc(null);

      const dims = `${incoming.width || 0}x${incoming.height || 0}`;
      if (incoming.width && incoming.height && lastDimsRef.current && lastDimsRef.current !== dims && decoderRef.current) {
        try {
          decoderRef.current.close();
        } catch {
          // ignore
        }
        decoderRef.current = null;
        waitingForKeyRef.current = true;
      }
      if (incoming.width && incoming.height) lastDimsRef.current = dims;

      if (!decoderRef.current || decoderRef.current.state === "closed") {
        if (incoming.is_keyframe) {
          pendingKeyRef.current = { bytes, ptsUs: incoming.pts_us || incoming.seq * 33333, seq: incoming.seq };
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
              setStreamInfo(
                navigator.userAgent.includes("Linux")
                  ? "Install gst-plugins-base + gst-libav for H.264"
                  : "No supported H.264 decoder"
              );
              return;
            }
            if (decoderRef.current && decoderRef.current.state === "configured") return;
            try {
              const dec = new VideoDecoder({
                output: (vf) => {
                  try {
                    const c = canvasRef.current;
                    if (c) {
                      if (c.width !== vf.displayWidth) c.width = vf.displayWidth;
                      if (c.height !== vf.displayHeight) c.height = vf.displayHeight;
                      c.getContext("2d")?.drawImage(vf, 0, 0);
                    }
                    lastDecodedAtRef.current = Date.now();
                    if (!hasDecodedRef.current) {
                      hasDecodedRef.current = true;
                      setHasDecoded(true);
                    }
                    const nextInfo = `${vf.displayWidth}×${vf.displayHeight} · H.264`;
                    if (lastInfoRef.current !== nextInfo) {
                      lastInfoRef.current = nextInfo;
                      setStreamInfo(nextInfo);
                    }
                  } finally {
                    vf.close();
                  }
                },
                error: () => {
                  try {
                    decoderRef.current?.close();
                  } catch {
                    // ignore
                  }
                  decoderRef.current = null;
                  waitingForKeyRef.current = true;
                  swFallbackRef.current = !swFallbackRef.current;
                  if (mode === "mirror") invoke("request_mirror_idr").catch(() => {});
                },
              });
              dec.configure(cfg);
              decoderRef.current = dec;
              waitingForKeyRef.current = true;
              const pk = pendingKeyRef.current;
              pendingKeyRef.current = null;
              if (pk) {
                let chunkData = pk.bytes;
                if (configRef.current && !containsSps(pk.bytes)) {
                  chunkData = new Uint8Array(configRef.current.length + pk.bytes.length);
                  chunkData.set(configRef.current, 0);
                  chunkData.set(pk.bytes, configRef.current.length);
                }
                try {
                  dec.decode(new EncodedVideoChunk({ type: "key", timestamp: pk.ptsUs, data: chunkData }));
                  waitingForKeyRef.current = false;
                } catch {
                  waitingForKeyRef.current = true;
                  if (mode === "mirror") invoke("request_mirror_idr").catch(() => {});
                }
              } else if (mode === "mirror") {
                invoke("request_mirror_idr").catch(() => {});
              }
            } catch {
              setStreamInfo("H.264 decoder init failed");
            }
          })
          .catch(() => {
            probingRef.current = false;
          });
        return;
      }

      const dec = decoderRef.current;
      if (!dec || dec.state !== "configured") return;
      if (waitingForKeyRef.current && !incoming.is_keyframe) return;
      if (!incoming.is_keyframe && dec.decodeQueueSize > 2) return;
      let chunkData = bytes;
      if (incoming.is_keyframe && configRef.current && !containsSps(bytes)) {
        chunkData = new Uint8Array(configRef.current.length + bytes.length);
        chunkData.set(configRef.current, 0);
        chunkData.set(bytes, configRef.current.length);
      }
      try {
        dec.decode(
          new EncodedVideoChunk({
            type: incoming.is_keyframe ? "key" : "delta",
            timestamp: incoming.pts_us || incoming.seq * 33333,
            data: chunkData,
          })
        );
        if (incoming.is_keyframe) waitingForKeyRef.current = false;
      } catch {
        waitingForKeyRef.current = true;
        if (mode === "mirror") invoke("request_mirror_idr").catch(() => {});
      }
    },
    [mode]
  );

  useEffect(() => {
    let active = true;
    invoke<[number, number] | null>("get_phone_screen_size")
      .then((sz) => {
        if (active && sz && sz[0] > 100 && sz[1] > 100) setPhoneSize(sz);
      })
      .catch(() => {});

    const evName = mode === "cam" ? "bridgerdroid-camera-frame" : "bridgerdroid-mirror-frame";
    // Subscribe FIRST so zero frames are lost between snapshot and listener attach!
    const unlistenPromise = listen<StreamFrameDto>(evName, (ev) => {
      const p = ev.payload;
      if (!p) return;
      if (mode === "cam") {
        if (p.seq !== lastSeq.current) {
          lastSeq.current = p.seq;
          feedFrame(p);
        }
      } else if (p.is_config || p.is_keyframe || p.seq > lastSeq.current) {
        lastSeq.current = Math.max(lastSeq.current, p.seq);
        feedFrame(p);
      }
    });

    const unCamStatePromise =
      mode === "cam"
        ? listen<{ active?: boolean }>("bridgerdroid-camera-state", (ev) => {
            if (ev.payload && ev.payload.active === false) {
              try { decoderRef.current?.close(); } catch { /* ignore */ }
              decoderRef.current = null;
              configRef.current = null;
              pendingKeyRef.current = null;
              waitingForKeyRef.current = true;
              lastDimsRef.current = "";
              const c = canvasRef.current;
              if (c) c.getContext("2d")?.clearRect(0, 0, c.width, c.height);
              setJpegSrc(null);
              hasDecodedRef.current = false;
              setHasDecoded(false);
              lastInfoRef.current = "";
              setStreamInfo("Stopped");
            }
          })
        : Promise.resolve(() => {});

    unlistenPromise.then(() => {
      if (!active) return;
      invoke<PeripheralsSnapshotDto>("get_peripherals_snapshot", {
        forceRefresh: false,
        includeFrames: true,
      })
        .then((snap) => {
          if (!active) return;
          if (mode === "cam") {
            if (snap.webcam_active && snap.latest_camera_frame) {
              lastSeq.current = Math.max(lastSeq.current, snap.latest_camera_frame.seq);
              feedFrame(snap.latest_camera_frame);
            } else if (!snap.webcam_active) {
              setStreamInfo("Stopped");
            }
          } else {
            if (snap.latest_mirror_config) feedFrame(snap.latest_mirror_config);
            if (snap.latest_mirror_frame) {
              lastSeq.current = Math.max(lastSeq.current, snap.latest_mirror_frame.seq);
              feedFrame(snap.latest_mirror_frame);
            }
          }
        })
        .catch(() => {});

      if (mode === "mirror") {
        invoke("request_mirror_idr").catch(() => {});
      }
    });

    // Retry IDR keyframe until first frame paints, or recover only when stream is genuinely stalled (>4s)
    const retryId = window.setInterval(() => {
      if (mode === "mirror" && (!hasDecodedRef.current || Date.now() - lastDecodedAtRef.current > 4000)) {
        invoke("request_mirror_idr").catch(() => {});
        lastDecodedAtRef.current = Date.now();
      }
    }, 1000);

    return () => {
      active = false;
      window.clearInterval(retryId);
      unlistenPromise.then((fn) => fn()).catch(() => {});
      unCamStatePromise.then((fn) => fn()).catch(() => {});
      try {
        decoderRef.current?.close();
      } catch {
        // ignore
      }
      decoderRef.current = null;
    };
  }, [feedFrame, mode]);

  const getActivePhoneDims = (): [number, number] => {
    const el = mode === "cam" || jpegSrc !== null ? imgRef.current : canvasRef.current;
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
    const el = mode === "cam" || jpegSrc !== null ? imgRef.current : canvasRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const [activeW, activeH] = getActivePhoneDims();
    // Account for object-fit: contain letterboxing inside the canvas/img box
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

  const sendPipInput = (payload: Record<string, unknown>) => {
    setInputErr(null);
    return invoke("multi_control_adb_input", payload).catch((e) => {
      const msg = String(e);
      setInputErr(msg);
      if (errTimerRef.current !== null) window.clearTimeout(errTimerRef.current);
      errTimerRef.current = window.setTimeout(() => {
        setInputErr(null);
        errTimerRef.current = null;
      }, 5000);
      throw e;
    });
  };

  useEffect(() => {
    const el = stageRef.current;
    if (mode !== "mirror" || !el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const now = Date.now();
      if (now - lastWheelRef.current < 220) return;
      lastWheelRef.current = now;
      const [activeW, activeH] = getActivePhoneDims();
      if (e.ctrlKey) {
        const pt = mapCoords(e.clientX, e.clientY) ?? [Math.round(activeW / 2), Math.round(activeH / 2)];
        sendPipInput({ kind: "pinch", x: pt[0], y: pt[1], keycode: e.deltaY < 0 ? 1 : 0 }).catch(() => {});
        return;
      }
      const midX = Math.round(activeW / 2);
      const yStart = Math.round(activeH * (e.deltaY > 0 ? 0.7 : 0.3));
      const yEnd = Math.round(activeH * (e.deltaY > 0 ? 0.3 : 0.7));
      sendPipInput({ kind: "swipe", x: midX, y: yStart, x2: midX, y2: yEnd }).catch(() => {});
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [mode, phoneSize, jpegSrc]);

  const handlePointerDown = (e: React.PointerEvent) => {
    if (mode !== "mirror") return;
    if (e.button === 1) {
      e.preventDefault();
      sendPipInput({ kind: "keyevent", keycode: 3 }).catch(() => {});
      return;
    }
    if (e.button === 2) {
      e.preventDefault();
      sendPipInput({ kind: "keyevent", keycode: 4 }).catch(() => {});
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
    if (mode !== "mirror" || !pointerDownRef.current) return;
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
      sendPipInput({ kind: heldMs >= 450 ? "long_press" : "tap", x: start.x, y: start.y }).catch(() => {});
    } else {
      sendPipInput({
        kind: "swipe",
        x: start.x,
        y: start.y,
        x2: end[0],
        y2: end[1],
      }).catch(() => {});
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (mode !== "mirror" || kbdOpen) return;
    if (e.key === " " || e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
    }
    if (e.key === "Enter") {
      e.preventDefault();
      sendPipInput({ kind: "keyevent", keycode: 66 }).catch(() => {});
    } else if (e.key === "Backspace") {
      e.preventDefault();
      sendPipInput({ kind: "keyevent", keycode: 67 }).catch(() => {});
    } else if (e.key === "Escape") {
      e.preventDefault();
      sendPipInput({ kind: "keyevent", keycode: 4 }).catch(() => {});
    } else if (e.key === "ArrowUp") {
      sendPipInput({ kind: "keyevent", keycode: 19 }).catch(() => {});
    } else if (e.key === "ArrowDown") {
      sendPipInput({ kind: "keyevent", keycode: 20 }).catch(() => {});
    } else if (e.key === "ArrowLeft") {
      sendPipInput({ kind: "keyevent", keycode: 21 }).catch(() => {});
    } else if (e.key === "ArrowRight") {
      sendPipInput({ kind: "keyevent", keycode: 22 }).catch(() => {});
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      sendPipInput({ kind: "text", text: e.key }).catch(() => {});
    }
  };

  const startWindowDrag = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, input, textarea, select, a")) return;
    getCurrentWindow().startDragging().catch(() => {});
  };

  return (
    <div className="m3-pip-root" tabIndex={0} onKeyDown={handleKeyDown}>
      {/* Slim draggable top header bar using explicit Tauri v2 startDragging() for rock-solid Win10/11 drag */}
      <div
        className="m3-pip-topbar"
        onMouseDown={startWindowDrag}
        title="Drag to reposition PiP window"
      >
        <span className="m3-pip-title" style={{ pointerEvents: "none", display: "inline-flex", alignItems: "center", gap: 5 }}>
          <GripHorizontal size={12} style={{ opacity: 0.72, flexShrink: 0 }} />
          {mode === "cam" ? "Camera PiP" : "Mirror PiP"}
          {streamInfo ? ` · ${streamInfo}` : ""}
        </span>
        <div className="m3-pip-top-actions">
          <button title="Open main window" onClick={() => invoke("show_main_window_cmd")}>
            <ExternalLink size={12} />
          </button>
          <button title="Close PiP" onClick={() => invoke("hide_pip_window")}>
            <X size={13} />
          </button>
        </div>
      </div>

      {/* Interactive Video Surface (Camera PiP can also be dragged from anywhere on the video!) */}
      <div
        ref={stageRef}
        className="m3-pip-stage"
        style={mode === "cam" ? { cursor: "move" } : undefined}
        onMouseDown={mode === "cam" ? startWindowDrag : undefined}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          pointerDownRef.current = null;
        }}
        onContextMenu={mode === "mirror" ? (e) => e.preventDefault() : undefined}
        title={mode === "mirror" ? "Click tap · Hold long-press · Right-click Back · Middle-click Home · Scroll / Ctrl+Scroll pinch · Type keys" : "Live Camera Preview"}
      >
        {jpegSrc ? (
          <img
            ref={imgRef}
            src={jpegSrc}
            alt="PiP Stream"
            draggable={false}
            style={{ width: "100%", height: "100%", objectFit: "contain", display: "block" }}
          />
        ) : (
          <canvas
            ref={canvasRef}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "contain",
              display: hasDecoded ? "block" : "none",
            }}
          />
        )}
        {!hasDecoded && (
          <div style={{ color: "#94a3b8", fontSize: 12, textAlign: "center", padding: 18 }}>
            {mode === "cam"
              ? streamInfo === "Stopped"
                ? "Camera stopped — start Virtual Camera to preview."
                : "Waiting for Camera stream…"
              : "Waiting for H.264 keyframe…\nStart Mirroring on PC if paused."}
          </div>
        )}
      </div>

      {/* Quick Error Banner for Missing ADB / Accessibility */}
      {inputErr && mode === "mirror" && (
        <div
          style={{
            position: "absolute",
            left: 8,
            right: 8,
            bottom: kbdOpen ? 88 : 48,
            background: "rgba(127, 29, 29, 0.92)",
            color: "#fecaca",
            fontSize: 11,
            lineHeight: 1.35,
            padding: "6px 9px",
            borderRadius: 8,
            textAlign: "center",
            wordBreak: "break-word",
            pointerEvents: "none",
            zIndex: 30,
          }}
        >
          {inputErr}
        </div>
      )}

      {/* Quick Keyboard Input Bar */}
      {kbdOpen && mode === "mirror" && (
        <div className="m3-pip-kbd">
          <input
            autoFocus
            value={kbdText}
            onChange={(e) => setKbdText(e.target.value)}
            placeholder="Type & press Enter…"
            onKeyDown={(e) => {
              if (e.key === "Enter" && kbdText) {
                sendPipInput({ kind: "text", text: kbdText })
                  .then(() => setKbdText(""))
                  .catch(() => {});
              } else if (e.key === "Escape") {
                setKbdOpen(false);
              }
            }}
          />
          <button
            onClick={() => {
              if (!kbdText) return;
              sendPipInput({ kind: "text", text: kbdText })
                .then(() => setKbdText(""))
                .catch(() => {});
            }}
          >
            Send
          </button>
        </div>
      )}

      {/* Bottom Hover Control Pill */}
      {mode === "mirror" && (
        <div className="m3-pip-controls">
          <button title="Back" onClick={() => sendPipInput({ kind: "keyevent", keycode: 4 }).catch(() => {})}>
            <ArrowLeft size={14} />
          </button>
          <button title="Home" onClick={() => sendPipInput({ kind: "keyevent", keycode: 3 }).catch(() => {})}>
            <Circle size={12} />
          </button>
          <button title="Recents" onClick={() => sendPipInput({ kind: "keyevent", keycode: 187 }).catch(() => {})}>
            <Layers size={13} />
          </button>
          <button
            title="Keyboard"
            style={kbdOpen ? { background: "rgba(129,140,248,0.4)" } : undefined}
            onClick={() => setKbdOpen((v) => !v)}
          >
            <Keyboard size={13} />
          </button>
          <button title="Wake / Power" onClick={() => sendPipInput({ kind: "keyevent", keycode: 26 }).catch(() => {})}>
            <Power size={13} />
          </button>
          <button title="Close PiP" onClick={() => invoke("hide_pip_window")}>
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
