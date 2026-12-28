import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ArrowLeft, Circle, Layers, X } from "lucide-react";
import type { PeripheralsSnapshotDto, StreamFrameDto } from "../types";

function isJpeg(b64: string): boolean {
  return b64.startsWith("/9j/");
}

/**
 * Borderless always-on-top Picture-in-Picture window for Phone Screen Mirroring or Camera preview.
 * Hover-only controls (Back, Home, Recents, Close) — zero chrome clutter.
 */
export function PipWindow() {
  const mode = window.location.search.includes("pip=cam") ? "cam" : "mirror";
  const [frame, setFrame] = useState<StreamFrameDto | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const decoderRef = useRef<VideoDecoder | null>(null);
  const lastSeq = useRef(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      invoke<PeripheralsSnapshotDto>("get_peripherals_snapshot")
        .then((snap) => {
          const next = mode === "cam" ? snap.latest_camera_frame : snap.latest_mirror_frame;
          if (next && next.seq !== lastSeq.current) {
            lastSeq.current = next.seq;
            setFrame(next);
          }
        })
        .catch(() => {});
    }, 100);
    return () => {
      window.clearInterval(id);
      try {
        decoderRef.current?.close();
      } catch {
        // ignore
      }
    };
  }, [mode]);

  useEffect(() => {
    if (!frame || !frame.nal_b64 || isJpeg(frame.nal_b64) || typeof VideoDecoder === "undefined") return;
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
          error: () => {},
        });
        dec.configure({ codec: "avc1.42E01F", optimizeForLatency: true });
        decoderRef.current = dec;
      } catch {
        return;
      }
    }
    if (!frame.is_config && decoderRef.current.state === "configured") {
      const bin = atob(frame.nal_b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      try {
        decoderRef.current.decode(
          new EncodedVideoChunk({
            type: frame.is_keyframe ? "key" : "delta",
            timestamp: frame.pts_us || frame.seq * 33333,
            data: bytes,
          })
        );
      } catch {
        // wait for IDR
      }
    }
  }, [frame]);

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
