import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  BellOff,
  Camera,
  Copy,
  ExternalLink,
  Pause,
  Play,
  Shield,
  SkipBack,
  SkipForward,
  Smartphone,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type {
  ClipboardHistoryItem,
  CommsSnapshotDto,
  DashboardSnapshot,
  GallerySnapshotDto,
  PeripheralsSnapshotDto,
} from "../types";
import { friendlyDeviceName } from "./M3Controls";
import { applyMaterialYouTheme } from "../theme";

function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" fill="none">
      <rect width="100" height="100" rx="24" fill="#111322" />
      <path d="M 21 76 A 29 32 0 0 1 79 76" stroke="#818CF8" strokeWidth="13" strokeLinecap="round" />
      <path d="M 21 48 A 21 21 0 1 1 36 67" stroke="#111322" strokeWidth="20" strokeLinecap="round" />
      <path d="M 21 48 A 21 21 0 1 1 36 67" stroke="#FFFFFF" strokeWidth="13" strokeLinecap="round" />
    </svg>
  );
}

export function TrayFlyout() {
  const [dash, setDash] = useState<DashboardSnapshot | null>(null);
  const [comms, setComms] = useState<CommsSnapshotDto | null>(null);
  const [gallery, setGallery] = useState<GallerySnapshotDto | null>(null);
  const [clips, setClips] = useState<ClipboardHistoryItem[]>([]);
  const [periph, setPeriph] = useState<PeripheralsSnapshotDto | null>(null);
  const [toast, setToast] = useState("");

  const ping = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(""), 2000);
  };

  const refresh = () => {
    invoke<DashboardSnapshot>("get_dashboard_snapshot").then(setDash).catch(() => {});
    invoke<CommsSnapshotDto>("get_comms_snapshot").then(setComms).catch(() => {});
    invoke<GallerySnapshotDto>("get_gallery_snapshot").then(setGallery).catch(() => {});
    invoke<ClipboardHistoryItem[]>("get_clipboard_history").then((l) => setClips(l.slice(0, 3))).catch(() => {});
    invoke<PeripheralsSnapshotDto>("get_peripherals_snapshot").then(setPeriph).catch(() => {});
  };

  useEffect(() => {
    refresh();
    const id = window.setInterval(refresh, 1600);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!dash) return;
    const pref = dash.settings.theme;
    const isDark =
      pref === "amoled" ||
      pref === "dark" ||
      (pref === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    const mode = pref === "amoled" ? "amoled" : isDark ? "dark" : "light";
    const phoneSeed = comms?.telemetry?.wallpaper_seed_hex;
    const seed =
      dash.settings.wallpaper_accent_sync && phoneSeed && /^#[0-9a-fA-F]{6}$/.test(phoneSeed)
        ? phoneSeed
        : dash.settings.accent_seed === "system"
        ? dash.system_accent_hex || "#818CF8"
        : dash.settings.accent_seed;
    applyMaterialYouTheme(seed, mode);
  }, [dash, comms?.telemetry?.wallpaper_seed_hex]);

  const connected = dash?.connection.connected ?? false;
  const rawTransport = dash?.connection.transport ?? "";
  const transportLabel = rawTransport === "ADB Wi-Fi"
    ? "ADB Wi-Fi"
    : rawTransport.toUpperCase().includes("USB")
    ? "USB"
    : "LAN";
  const rtt = dash?.connection.rtt_ms;
  const recentPhotos = (gallery?.items ?? []).filter((i) => i.thumb_data_url).slice(0, 4);
  const tel = comms?.telemetry;
  const dndOn = Boolean(comms?.prefs.dnd_enabled);
  const meetingOn = Boolean(comms?.prefs.ultra_privacy_mode && comms?.prefs.dnd_enabled);
  const stealthOn = Boolean(comms?.prefs.ultra_privacy_mode || comms?.prefs.privacy_hide_body_in_toasts);
  const deviceLabel = friendlyDeviceName(
    dash?.connection.peer_name,
    dash?.settings.device_friendly_names,
    dash?.connection.peer_device_id
  );

  return (
    <div className="m3-flyout">
      <div className="m3-flyout-head">
        <div style={{ display: "flex", alignItems: "center", gap: 9, minWidth: 0 }}>
          <Logo size={24} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 13.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {connected ? deviceLabel : "BridgerDroid"}
            </div>
            <div className="m3-muted m3-num" style={{ fontSize: 11.5 }}>
              {connected
                ? `${transportLabel}${rtt != null ? ` · ${rtt} ms` : ""}${tel ? ` · ${tel.battery_pct}%${tel.is_charging ? "⚡" : ""}` : ""}`
                : "Offline · waiting for phone"}
            </div>
          </div>
        </div>
        <div style={{ display: "flex", gap: 4 }}>
          <button
            className="m3-win-btn"
            title="Open Full App"
            onClick={() => invoke("show_main_window_cmd")}
          >
            <ExternalLink size={14} />
          </button>
          <button
            className="m3-win-btn"
            title="Close"
            onClick={() => invoke("hide_flyout_cmd")}
          >
            <X size={15} />
          </button>
        </div>
      </div>

      <div className="m3-flyout-toggles" style={{ gridTemplateColumns: "repeat(5, 1fr)" }}>
        <button
          className={`m3-flyout-tile ${dndOn ? "active" : ""}`}
          title="Do Not Disturb — pause desktop notification popups"
          onClick={() => {
            if (!comms) return;
            const next = !dndOn;
            invoke("update_notification_prefs", {
              prefs: { ...comms.prefs, dnd_enabled: next },
            }).then(() => {
              refresh();
              ping(next ? "DND ON (Popups paused)" : "DND OFF");
            });
          }}
        >
          <BellOff size={15} />
          <span>{dndOn ? "DND ON" : "DND"}</span>
        </button>
        <button
          className={`m3-flyout-tile ${meetingOn ? "active" : ""}`}
          onClick={() =>
            invoke("set_meeting_mode", { enabled: !meetingOn })
              .then(() => {
                refresh();
                ping(!meetingOn ? "Meeting Mode ON" : "Meeting Mode OFF");
              })
              .catch(() => {})
          }
        >
          <VideoOff size={15} />
          <span>Meeting</span>
        </button>
        <button
          className={`m3-flyout-tile ${stealthOn ? "active" : ""}`}
          onClick={() => {
            if (!comms) return;
            const next = !stealthOn;
            invoke("update_notification_prefs", {
              prefs: {
                ...comms.prefs,
                ultra_privacy_mode: next,
                privacy_hide_body_in_toasts: next,
              },
            }).then(() => {
              refresh();
              ping(next ? "Stealth Privacy ON" : "Stealth Privacy OFF");
            });
          }}
        >
          <Shield size={15} />
          <span>Stealth</span>
        </button>
        <button
          className="m3-flyout-tile"
          onClick={() =>
            invoke("capture_and_send_screenshot")
              .then(() => ping("Sent PC shot"))
              .catch(() => ping("Connect phone first"))
          }
        >
          <Camera size={15} />
          <span>PC Shot</span>
        </button>
        <button
          className="m3-flyout-tile"
          onClick={() =>
            invoke("find_phone", { ringStart: true, ringerMode: null })
              .then(() => ping("Ringing phone…"))
              .catch(() => ping("Connect phone first"))
          }
        >
          <Smartphone size={15} />
          <span>Ring</span>
        </button>
      </div>

      <div className="m3-flyout-section">
        <div className="m3-flyout-label">Recent Captures</div>
        {recentPhotos.length === 0 ? (
          <div className="m3-muted" style={{ fontSize: 12 }}>No thumbnails cached yet.</div>
        ) : (
          <div className="m3-flyout-strip">
            {recentPhotos.map((item) => (
              <button
                key={item.media_id}
                className="m3-flyout-thumb"
                title={`Copy ${item.filename}`}
                onClick={() =>
                  invoke("gallery_copy_or_drag", { mediaId: item.media_id })
                    .then(() => ping(`Copied ${item.filename}`))
                    .catch(() => ping("Fetching full original…"))
                }
              >
                <img src={item.thumb_data_url!} alt={item.filename} />
              </button>
            ))}
          </div>
        )}
      </div>

      {dash?.latest_otp && (
        <div className="m3-flyout-otp">
          <div>
            <div style={{ fontSize: 10.5, opacity: 0.85 }}>OTP · {dash.latest_otp.sender}</div>
            <div className="m3-num" style={{ fontWeight: 700, fontSize: 18, letterSpacing: "0.14em" }}>
              {dash.latest_otp.code}
            </div>
          </div>
          <button
            className="m3-btn"
            style={{ padding: "6px 12px", fontSize: 12 }}
            onClick={() =>
              invoke("auto_type_otp", { code: dash.latest_otp!.code })
                .then(() => ping("Auto-typed OTP"))
                .catch(() => {})
            }
          >
            Auto-Type
          </button>
        </div>
      )}

      <div className="m3-flyout-section" style={{ flex: 1, minHeight: 0, overflow: "hidden" }}>
        <div className="m3-flyout-label">Clipboard</div>
        {clips.length === 0 ? (
          <div className="m3-muted" style={{ fontSize: 12 }}>Clipboard history empty.</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
            {clips.map((c) => (
              <button
                key={c.id}
                className="m3-flyout-clip"
                onClick={() =>
                  invoke("copy_clipboard_item", { id: c.id })
                    .then(() => ping("Copied"))
                    .catch(() => {})
                }
              >
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1, textAlign: "left" }}>
                  {c.kind === "image" ? `Image (${c.text})` : c.text}
                </span>
                <Copy size={12} />
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="m3-flyout-media">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontWeight: 600, fontSize: 12.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {comms?.pc_media.title || "No media playing"}
            </div>
            <div className="m3-muted" style={{ fontSize: 11, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {comms?.pc_media.artist || "Now Playing"}
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center" }}>
            <button className="m3-win-btn" onClick={() => invoke("control_pc_media", { action: "prev" })}>
              <SkipBack size={13} />
            </button>
            <button className="m3-win-btn" onClick={() => invoke("control_pc_media", { action: "play_pause" })}>
              {comms?.pc_media.is_playing ? <Pause size={14} /> : <Play size={14} />}
            </button>
            <button className="m3-win-btn" onClick={() => invoke("control_pc_media", { action: "next" })}>
              <SkipForward size={13} />
            </button>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6 }}>
          <button
            className="m3-win-btn"
            style={{ width: 26, height: 26 }}
            onClick={() =>
              invoke("set_audio_volume", {
                targetId: "__master__",
                volume: null,
                muted: !(periph?.mixer.master_muted ?? false),
                setDefaultOutput: false,
              }).then(refresh)
            }
          >
            {periph?.mixer.master_muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
          </button>
          <input
            type="range"
            className="m3-range"
            min={0}
            max={1}
            step={0.02}
            value={periph?.mixer.master_volume ?? 0.5}
            onChange={(e) =>
              invoke("set_audio_volume", {
                targetId: "__master__",
                volume: Number(e.target.value),
                muted: null,
                setDefaultOutput: false,
              }).then(refresh)
            }
          />
          <span className="m3-muted m3-num" style={{ fontSize: 11, width: 32, textAlign: "right" }}>
            {Math.round((periph?.mixer.master_volume ?? 0.5) * 100)}%
          </span>
        </div>
        {(periph?.mixer.outputs ?? []).length > 1 && (
          <div style={{ display: "flex", gap: 5, marginTop: 7, overflowX: "auto" }}>
            {(periph?.mixer.outputs ?? []).slice(0, 3).map((ep) => (
              <button
                key={ep.endpoint_id}
                className={`m3-swatch ${ep.is_default ? "active" : ""}`}
                style={{ fontSize: 10.5, padding: "3px 8px", whiteSpace: "nowrap" }}
                onClick={() =>
                  invoke("set_audio_volume", {
                    targetId: ep.endpoint_id,
                    volume: null,
                    muted: null,
                    setDefaultOutput: true,
                  }).then(() => {
                    refresh();
                    ping(`Audio → ${ep.name.split("(")[0].trim()}`);
                  })
                }
              >
                {ep.name.split("(")[0].trim()}
              </button>
            ))}
          </div>
        )}
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 11, paddingTop: 4, borderTop: "1px solid var(--outline-subtle)" }}>
        <button
          className="m3-btn text"
          style={{ padding: "2px 6px", fontSize: 11 }}
          onClick={() => invoke("open_external_url", { url: "https://bridgerbase.sensegamein.workers.dev" })}
        >
          BridgerBase Community
        </button>
        <button
          className="m3-btn text"
          style={{ padding: "2px 6px", fontSize: 11 }}
          onClick={() => invoke("open_external_url", { url: "https://bridgerbase.sensegamein.workers.dev/feedback" })}
        >
          Feedback
        </button>
      </div>

      {toast && <div className="m3-flyout-toast">{toast}</div>}
    </div>
  );
}
