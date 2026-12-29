import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ArrowLeft, Circle, Layers, X } from "lucide-react";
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
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const decoderRef = useRef<VideoDecoder | null>(null);
  const configRef = useRef<Uint8Array | null>(null);
  const lastDimsRef = useRef<string>("");
  const lastSeq = useRef(0);

  useEffect(() => {
    invoke<PeripheralsSnapshotDto>("get_peripherals_snapshot")
      .then((snap) => {
        const next = mode === "cam" ? snap.latest_camera_frame : snap.latest_mirror_frame;
        if (next) {
          lastSeq.current = next.seq;
          setFrame(next);
        }
      })
      .catch(() => {});

    if (mode === "mirror") {
      invoke("request_mirror_idr").catch(() => {});
    }

    const evName = mode === "cam" ? "bridgerdroid-camera-frame" : "bridgerdroid-mirror-frame";
    const unlisten = listen<StreamFrameDto>(evName, (ev) => {
      if (ev.payload && ev.payload.seq !== lastSeq.current) {
        lastSeq.current = ev.payload.seq;
        setFrame(ev.payload);
      }
    });

    return () => {
      unlisten.then((fn) => fn()).catch(() => {});
      try {
        decoderRef.current?.close();
      } catch {
        // ignore
      }
      decoderRef.current = null;
    };
  }, [mode]);

  useEffect(() => {
    if (!frame || !frame.nal_b64 || isJpeg(frame.nal_b64) || typeof VideoDecoder === "undefined") return;
    let bytes: Uint8Array;
    try {
      bytes = b64ToBytes(frame.nal_b64);
    } catch {
      return;
    }
    if (frame.is_config) {
      configRef.current = bytes;
      return;
    }
    const dims = `${frame.width || 0}x${frame.height || 0}`;
    if (frame.width && frame.height && lastDimsRef.current && lastDimsRef.current !== dims && decoderRef.current) {
      try { decoderRef.current.close(); } catch { /* ignore */ }
      decoderRef.current = null;
    }
    if (frame.width && frame.height) lastDimsRef.current = dims;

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
            vf.close();
          },
          error: () => {
            try { decoderRef.current?.close(); } catch { /* ignore */ }
            decoderRef.current = null;
            if (mode === "mirror") invoke("request_mirror_idr").catch(() => {});
          },
        });
        dec.configure({ codec: "avc1.42E01F", optimizeForLatency: true, hardwareAcceleration: "prefer-software" });
        decoderRef.current = dec;
      } catch {
        return;
      }
    }
    const dec = decoderRef.current;
    if (!dec || dec.state !== "configured") return;
    if (!frame.is_keyframe && dec.decodeQueueSize > 3) return;
    let chunkData = bytes;
    if (frame.is_keyframe && configRef.current && bytes[4] !== 0x67 && bytes[3] !== 0x67) {
      chunkData = new Uint8Array(configRef.current.length + bytes.length);
      chunkData.set(configRef.current, 0);
      chunkData.set(bytes, configRef.current.length);
    }
    try {
      dec.decode(
        new EncodedVideoChunk({
          type: frame.is_keyframe ? "key" : "delta",
          timestamp: frame.pts_us || frame.seq * 33333,
          data: chunkData,
        })
      );
    } catch {
      if (mode === "mirror") invoke("request_mirror_idr").catch(() => {});
    }
  }, [frame, mode]);

  return (
    <div className="m3-pip-root" data-tauri-drag-region>
      {frame && isJpeg(frame.nal_b64) ? (
        <img
          src={`data:image/jpeg;base64,${frame.nal_b64}`}
          alt="PiP Stream"
          style={{ width: "100%", height: "100%", objectFit: "contain", pointerEvents: "none" }}
        />
      ) : frame ? (
        <canvas
          ref={canvasRef}
          style={{ width: "100%", height: "100%", objectFit: "contain", pointerEvents: "none" }}
        />
      ) : (
        <div style={{ color: "#94a3b8", fontSize: 12, textAlign: "center", padding: 16 }}>
          Waiting for {mode === "cam" ? "Camera" : "Mirroring"} stream…
        </div>
      )}

      <div className="m3-pip-controls">
        <button title="Back" onClick={() => invoke("multi_control_adb_input", { kind: "keyevent", keycode: 4 })}>
          <ArrowLeft size={14} />
        </button>
        <button title="Home" onClick={() => invoke("multi_control_adb_input", { kind: "keyevent", keycode: 3 })}>
          <Circle size={13} />
        </button>
        <button title="Recents" onClick={() => invoke("multi_control_adb_input", { kind: "keyevent", keycode: 187 })}>
          <Layers size={13} />
        </button>
        <button title="Close PiP" onClick={() => invoke("hide_pip_window")}>
          <X size={14} />
        </button>
      </div>
    </div>
  );
}
