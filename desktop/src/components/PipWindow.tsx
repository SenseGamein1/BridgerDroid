import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  ArrowLeft,
  Circle,
  ExternalLink,
  Keyboard,
  Layers,
  Power,
  X,
} from "lucide-react";
import type { PeripheralsSnapshotDto, StreamFrameDto } from "../types";

function isJpeg(b64: string): boolean {
  return b64.startsWith("/9j/");
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function PipWindow() {
  const mode = window.location.search.includes("pip=cam") ? "cam" : "mirror";
  const [frame, setFrame] = useState<StreamFrameDto | null>(null);
  const [hasDecoded, setHasDecoded] = useState(false);
  const [streamInfo, setStreamInfo] = useState("");
  const [kbdOpen, setKbdOpen] = useState(false);
  const [kbdText, setKbdText] = useState("");
  const [phoneSize, setPhoneSize] = useState<[number, number]>([1080, 2400]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const decoderRef = useRef<VideoDecoder | null>(null);
  const configRef = useRef<Uint8Array | null>(null);
  const lastDimsRef = useRef<string>("");
  const lastSeq = useRef(0);
  const hasDecodedRef = useRef(false);
  const pointerDownRef = useRef<{ x: number; y: number; t: number } | null>(null);

  const feedFrame = useCallback(
    (incoming: StreamFrameDto) => {
      if (!incoming || !incoming.nal_b64) return;
      if (isJpeg(incoming.nal_b64)) {
        setHasDecoded(true);
        hasDecodedRef.current = true;
        setStreamInfo(`${incoming.width || "?"}×${incoming.height || "?"} · JPEG`);
        setFrame(incoming);
        return;
      }

      let bytes: Uint8Array;
      try {
        bytes = b64ToBytes(incoming.nal_b64);
      } catch {
        return;
      }
      if (incoming.is_config) {
        configRef.current = bytes;
        return;
      }
      setFrame(incoming);
      if (typeof VideoDecoder === "undefined") {
        setStreamInfo("WebCodecs unavailable");
        return;
      }

      const dims = `${incoming.width || 0}x${incoming.height || 0}`;
      if (incoming.width && incoming.height && lastDimsRef.current && lastDimsRef.current !== dims && decoderRef.current) {
        try {
          decoderRef.current.close();
        } catch {
          // ignore
        }
        decoderRef.current = null;
      }
      if (incoming.width && incoming.height) lastDimsRef.current = dims;

      if (!decoderRef.current || decoderRef.current.state === "closed") {
        try {
          const dec = new VideoDecoder({
            output: (vf) => {
              const c = canvasRef.current;
              if (c) {
                if (c.width !== vf.displayWidth) c.width = vf.displayWidth;
                if (c.height !== vf.displayHeight) c.height = vf.displayHeight;
                c.getContext("2d")?.drawImage(vf, 0, 0);
              }
              hasDecodedRef.current = true;
              setHasDecoded(true);
              setStreamInfo(`${vf.displayWidth}×${vf.displayHeight} · H.264`);
              vf.close();
            },
            error: () => {
              try {
                decoderRef.current?.close();
              } catch {
                // ignore
              }
              decoderRef.current = null;
              if (mode === "mirror") invoke("request_mirror_idr").catch(() => {});
            },
          });
          dec.configure({
            codec: "avc1.42E01F",
            optimizeForLatency: true,
            hardwareAcceleration: "prefer-software",
          });
          decoderRef.current = dec;
        } catch {
          return;
        }
      }

      const dec = decoderRef.current;
      if (!dec || dec.state !== "configured") return;
      if (!incoming.is_keyframe && dec.decodeQueueSize > 3) return;
      let chunkData = bytes;
      if (incoming.is_keyframe && configRef.current && bytes[4] !== 0x67 && bytes[3] !== 0x67) {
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
      } catch {
        if (mode === "mirror") invoke("request_mirror_idr").catch(() => {});
      }
    },
    [mode]
  );

  useEffect(() => {
    invoke<[number, number] | null>("get_phone_screen_size")
      .then((sz) => {
        if (sz && sz[0] > 100 && sz[1] > 100) setPhoneSize(sz);
      })
      .catch(() => {});

    invoke<PeripheralsSnapshotDto>("get_peripherals_snapshot", {
      forceRefresh: false,
      includeFrames: true,
    })
      .then((snap) => {
        if (mode === "cam") {
          if (snap.latest_camera_frame) {
            lastSeq.current = snap.latest_camera_frame.seq;
            feedFrame(snap.latest_camera_frame);
          }
        } else {
          if (snap.latest_mirror_config) {
            feedFrame(snap.latest_mirror_config);
          }
          if (snap.latest_mirror_frame) {
            lastSeq.current = snap.latest_mirror_frame.seq;
            feedFrame(snap.latest_mirror_frame);
          }
        }
      })
      .catch(() => {});

    if (mode === "mirror") {
      invoke("request_mirror_idr").catch(() => {});
    }

    // Retry IDR keyframe until the first frame actually paints inside PiP!
    const retryId = window.setInterval(() => {
      if (mode === "mirror" && !hasDecodedRef.current) {
        invoke("request_mirror_idr").catch(() => {});
      }
    }, 1200);

    const evName = mode === "cam" ? "bridgerdroid-camera-frame" : "bridgerdroid-mirror-frame";
    const unlisten = listen<StreamFrameDto>(evName, (ev) => {
      if (ev.payload && (ev.payload.is_config || ev.payload.seq !== lastSeq.current)) {
        lastSeq.current = ev.payload.seq;
        feedFrame(ev.payload);
      }
    });

    return () => {
      window.clearInterval(retryId);
      unlisten.then((fn) => fn()).catch(() => {});
      try {
        decoderRef.current?.close();
      } catch {
        // ignore
      }
      decoderRef.current = null;
    };
  }, [feedFrame, mode]);

  const mapCoords = (clientX: number, clientY: number): [number, number] | null => {
    const el = mode === "cam" || (frame && isJpeg(frame.nal_b64)) ? imgRef.current : canvasRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    // Account for object-fit: contain letterboxing inside the canvas/img box
    const natW = el instanceof HTMLCanvasElement ? el.width || phoneSize[0] : el.naturalWidth || phoneSize[0];
    const natH = el instanceof HTMLCanvasElement ? el.height || phoneSize[1] : el.naturalHeight || phoneSize[1];
    const scale = Math.min(rect.width / natW, rect.height / natH);
    const drawnW = natW * scale;
    const drawnH = natH * scale;
    const offX = (rect.width - drawnW) / 2;
    const offY = (rect.height - drawnH) / 2;
    const relX = (clientX - rect.left - offX) / drawnW;
    const relY = (clientY - rect.top - offY) / drawnH;
    if (relX < 0 || relX > 1 || relY < 0 || relY > 1) return null;
    return [Math.round(relX * phoneSize[0]), Math.round(relY * phoneSize[1])];
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (mode !== "mirror" || e.button !== 0) return;
    const pt = mapCoords(e.clientX, e.clientY);
    if (pt) pointerDownRef.current = { x: pt[0], y: pt[1], t: Date.now() };
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (mode !== "mirror" || !pointerDownRef.current) return;
    const start = pointerDownRef.current;
    pointerDownRef.current = null;
    const end = mapCoords(e.clientX, e.clientY);
    if (!end) return;
    const dist = Math.hypot(end[0] - start.x, end[1] - start.y);
    if (dist < 28) {
      invoke("multi_control_adb_input", { kind: "tap", x: start.x, y: start.y }).catch(() => {});
    } else {
      invoke("multi_control_adb_input", {
        kind: "swipe",
        x: start.x,
        y: start.y,
        x2: end[0],
        y2: end[1],
      }).catch(() => {});
    }
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (mode !== "mirror") return;
    const midX = Math.round(phoneSize[0] / 2);
    const yStart = Math.round(phoneSize[1] * (e.deltaY > 0 ? 0.7 : 0.3));
    const yEnd = Math.round(phoneSize[1] * (e.deltaY > 0 ? 0.3 : 0.7));
    invoke("multi_control_adb_input", { kind: "swipe", x: midX, y: yStart, x2: midX, y2: yEnd }).catch(() => {});
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (mode !== "mirror" || kbdOpen) return;
    if (e.key === "Enter") {
      invoke("multi_control_adb_input", { kind: "keyevent", keycode: 66 }).catch(() => {});
    } else if (e.key === "Backspace") {
      invoke("multi_control_adb_input", { kind: "keyevent", keycode: 67 }).catch(() => {});
    } else if (e.key === "Escape") {
      invoke("multi_control_adb_input", { kind: "keyevent", keycode: 4 }).catch(() => {});
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      invoke("multi_control_adb_input", { kind: "text", text: e.key }).catch(() => {});
    }
  };

  return (
    <div className="m3-pip-root" tabIndex={0} onKeyDown={handleKeyDown}>
      {/* Slim draggable top header bar so clicking the video interacts with the phone cleanly */}
      <div className="m3-pip-topbar" data-tauri-drag-region>
        <span className="m3-pip-title" data-tauri-drag-region>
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

      {/* Interactive Video Surface */}
      <div
        className="m3-pip-stage"
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onWheel={handleWheel}
        title={mode === "mirror" ? "Click to tap · Drag to swipe · Scroll · Type keys" : "Live Camera Preview"}
      >
        {frame && isJpeg(frame.nal_b64) ? (
          <img
            ref={imgRef}
            src={`data:image/jpeg;base64,${frame.nal_b64}`}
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
              ? "Waiting for Camera stream…"
              : "Waiting for H.264 keyframe…\nStart Mirroring on PC if paused."}
          </div>
        )}
      </div>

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
                invoke("multi_control_adb_input", { kind: "text", text: kbdText })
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
              invoke("multi_control_adb_input", { kind: "text", text: kbdText })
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
          <button title="Back" onClick={() => invoke("multi_control_adb_input", { kind: "keyevent", keycode: 4 })}>
            <ArrowLeft size={14} />
          </button>
          <button title="Home" onClick={() => invoke("multi_control_adb_input", { kind: "keyevent", keycode: 3 })}>
            <Circle size={12} />
          </button>
          <button title="Recents" onClick={() => invoke("multi_control_adb_input", { kind: "keyevent", keycode: 187 })}>
            <Layers size={13} />
          </button>
          <button
            title="Keyboard"
            style={kbdOpen ? { background: "rgba(129,140,248,0.4)" } : undefined}
            onClick={() => setKbdOpen((v) => !v)}
          >
            <Keyboard size={13} />
          </button>
          <button title="Wake / Power" onClick={() => invoke("multi_control_adb_input", { kind: "keyevent", keycode: 26 })}>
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
