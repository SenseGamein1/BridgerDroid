import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Battery,
  BatteryCharging,
  Bell,
  MessageSquare,
  PhoneCall,
  PhoneOff,
  RefreshCw,
  Send,
  Smartphone,
  Thermometer,
  Volume2,
  VolumeX,
  Wifi,
} from "lucide-react";
import { M3Segmented } from "./BridgerPrimitives";
import type { CommsSnapshotDto, PeerCapabilitiesDto } from "../types";

type NotifyFn = (kind: "info" | "warn" | "err", text: string) => void;

export function CallsSmsView({
  notify,
  peerCaps,
}: {
  notify: NotifyFn;
  peerCaps?: PeerCapabilitiesDto | null;
}) {
  const [comms, setComms] = useState<CommsSnapshotDto | null>(null);
  const [quickSms, setQuickSms] = useState("On my way — I'll call you back soon.");
  const [smsTo, setSmsTo] = useState("");
  const [smsBody, setSmsBody] = useState("");
  const [revTitle, setRevTitle] = useState("");
  const [revBody, setRevBody] = useState("");
  const [ringing, setRinging] = useState(false);

  const load = () => {
    invoke<CommsSnapshotDto>("get_comms_snapshot").then(setComms).catch(() => {});
  };

  useEffect(() => {
    load();
    // Auto-hydrate recent SMS threads immediately on opening Calls & SMS
    invoke("request_sms_sync", { limit: 40 }).catch(() => {});
    const id = window.setInterval(load, 1600);
    return () => window.clearInterval(id);
  }, []);

  const tel = comms?.telemetry;
  const call = comms?.active_call;
  const ringerSub =
    tel?.ringer_mode === "silent"
      ? "Sound muted"
      : tel?.ringer_mode === "vibrate"
      ? "Vibrate only"
      : tel?.ringer_mode === "normal"
      ? "Ring active"
      : "Status";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {peerCaps?.edition === "standard" && (
        <div className="m3-banner warn" style={{ justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
          <span>
            Phone is running <strong>Standard Edition</strong> (Play-Protect clean). Find My Phone, Ringer, and Reverse Alerts work fully — install <strong>Full Edition</strong> for SMS &amp; Call controls.
          </span>
          <button
            className="m3-btn tonal"
            style={{ padding: "5px 11px", fontSize: 12 }}
            onClick={() => invoke("open_external_url", { url: "https://github.com/SenseGamein1/BridgerDroid/releases/latest" })}
          >
            Get Full APK
          </button>
        </div>
      )}
      {peerCaps?.edition === "full" && !peerCaps.sms_granted && (
        <div className="m3-banner warn">
          <span>
            SMS permission is not granted yet on Android — open <strong>BridgerDroid → More → Settings</strong> on your phone and allow <strong>Calls &amp; SMS</strong> to sync threads.
          </span>
        </div>
      )}
      {call && (
        <div className="m3-otp-banner" style={{ borderLeft: "4px solid var(--md-primary)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <PhoneCall size={22} />
            <div>
              <strong>{call.status === "ringing" ? "Incoming Call" : "Active Call"}</strong>
              <div style={{ fontSize: 13 }}>
                {call.display_name || "Unknown"} · <span className="m3-num">{call.phone_number}</span>
              </div>
            </div>
          </div>
          <div className="m3-chips" style={{ flexWrap: "wrap" }}>
            {call.status === "ringing" && (
              <button
                className="m3-btn"
                onClick={() =>
                  invoke("call_command", { action: "accept", quickSms: null })
                    .then(() => notify("info", "Answering call on phone…"))
                    .catch((e) => notify("warn", String(e)))
                }
              >
                Accept
              </button>
            )}
            <button
              className="m3-btn danger"
              onClick={() =>
                invoke("call_command", {
                  action: call.status === "ringing" ? "reject" : "hangup",
                  quickSms: null,
                })
                  .then(() => notify("info", call.status === "ringing" ? "Declined call" : "Ended call"))
                  .catch((e) => notify("warn", String(e)))
              }
            >
              <PhoneOff size={14} /> {call.status === "ringing" ? "Decline" : "Hang Up"}
            </button>
            <input
              className="m3-select"
              style={{ width: 210 }}
              value={quickSms}
              onChange={(e) => setQuickSms(e.target.value)}
            />
            <button
              className="m3-btn tonal"
              onClick={() =>
                invoke("call_command", { action: "quick_sms", quickSms })
                  .then(() => notify("info", "Sent quick reply SMS"))
                  .catch((e) => notify("warn", String(e)))
              }
            >
              Quick SMS
            </button>
          </div>
        </div>
      )}

      <div className="m3-bento">
        <div className="m3-card">
          <div className="m3-card-head">
            <h2 className="m3-title">
              <Smartphone size={17} /> Phone Status &amp; Find My Phone
            </h2>
          </div>
          <div className="m3-stat-grid">
            <div className="m3-stat-card">
              <span className="m3-muted" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                {tel?.is_charging ? <BatteryCharging size={13} /> : <Battery size={13} />} Battery
              </span>
              <strong className="m3-num" style={{ fontSize: 20 }}>
                {tel ? `${tel.battery_pct}%` : "—"}
              </strong>
              <span className="m3-muted" style={{ fontSize: 11 }}>
                {tel?.is_charging ? `Charging${tel.charge_eta_min ? ` · ${tel.charge_eta_min}m left` : ""}` : "On battery"}
              </span>
            </div>
            <div className="m3-stat-card">
              <span className="m3-muted" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                <Thermometer size={13} /> Temp
              </span>
              <strong className="m3-num" style={{ fontSize: 20 }}>
                {tel && tel.battery_temp_c > 0 ? `${tel.battery_temp_c.toFixed(1)}°C` : "—"}
              </strong>
              <span className="m3-muted" style={{ fontSize: 11 }}>
                {tel && tel.battery_temp_c >= 42 ? "Warm!" : "Healthy"}
              </span>
            </div>
            <div className="m3-stat-card">
              <span className="m3-muted" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                <Wifi size={13} /> Signal
              </span>
              <strong className="m3-num" style={{ fontSize: 20 }}>
                {tel ? `${tel.wifi_rssi_dbm}` : "—"}
              </strong>
              <span className="m3-muted" style={{ fontSize: 11 }}>dBm Wi-Fi</span>
            </div>
            <div className="m3-stat-card">
              <span className="m3-muted" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                {tel?.ringer_mode === "silent" ? <VolumeX size={13} /> : <Volume2 size={13} />} Ringer
              </span>
              <strong style={{ fontSize: 17, textTransform: "capitalize" }}>
                {tel?.ringer_mode || "—"}
              </strong>
              <span className="m3-muted" style={{ fontSize: 11 }}>{ringerSub}</span>
            </div>
          </div>

          <div className="m3-chips" style={{ flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
            <div className="m3-chips">
              <button
                className="m3-btn"
                onClick={() =>
                  invoke("find_phone", { ringStart: !ringing, ringerMode: null })
                    .then(() => {
                      const next = !ringing;
                      setRinging(next);
                      notify("info", next ? "Ringing phone at max volume (auto-stops in 45s)" : "Stopped ringing");
                    })
                    .catch((e) => notify("warn", String(e)))
                }
              >
                {ringing ? "Stop Ringing" : "Ring My Phone"}
              </button>
            </div>
            <M3Segmented
              value={(tel?.ringer_mode || "normal") as "normal" | "vibrate" | "silent"}
              onChange={(mode) =>
                invoke("find_phone", { ringStart: false, ringerMode: mode })
                  .then(() => {
                    setRinging(false);
                    notify(
                      "info",
                      mode === "silent"
                        ? "Switched phone to Silent (requires DND Access on phone)"
                        : `Switched phone to ${mode === "vibrate" ? "Vibrate" : "Normal"}`
                    );
                    window.setTimeout(load, 250);
                  })
                  .catch((e) => notify("warn", String(e)))
              }
              options={[
                { value: "normal", label: "Normal" },
                { value: "vibrate", label: "Vibrate" },
                { value: "silent", label: "Silent" },
              ]}
            />
          </div>
        </div>

        <div className="m3-card">
          <h2 className="m3-title">
            <Bell size={17} /> Send Alert to Phone
          </h2>
          <span className="m3-muted">
            Push a custom reminder or notification directly from Windows onto your phone.
          </span>
          <div className="m3-field">
            <label>Title</label>
            <input value={revTitle} onChange={(e) => setRevTitle(e.target.value)} placeholder="Laundry done" />
          </div>
          <div className="m3-field">
            <label>Message</label>
            <input value={revBody} onChange={(e) => setRevBody(e.target.value)} placeholder="Head downstairs in 5 min" />
          </div>
          <button
            className="m3-btn tonal"
            onClick={() =>
              invoke("send_reverse_alert", { title: revTitle || "BridgerDroid PC", text: revBody })
                .then(() => {
                  setRevTitle("");
                  setRevBody("");
                  notify("info", "Alert sent to phone");
                })
                .catch((e) => notify("warn", String(e)))
            }
          >
            <Send size={14} /> Push to Phone
          </button>
        </div>
      </div>

      <div className="m3-card">
        <div className="m3-card-head">
          <h2 className="m3-title">
            <MessageSquare size={17} /> SMS Messages ({comms?.sms_messages.length ?? 0})
          </h2>
          <button
            className="m3-btn outlined"
            onClick={() =>
              invoke("request_sms_sync", { limit: 40 })
                .then(() => notify("info", "Refreshing SMS threads…"))
                .catch((e) => notify("warn", String(e)))
            }
          >
            <RefreshCw size={14} /> Refresh
          </button>
        </div>

        <div className="m3-fields-row">
          <div className="m3-field" style={{ maxWidth: 220 }}>
            <label>Recipient Phone Number</label>
            <input value={smsTo} onChange={(e) => setSmsTo(e.target.value)} placeholder="+91 98…" />
          </div>
          <div className="m3-field">
            <label>Message</label>
            <input
              value={smsBody}
              onChange={(e) => setSmsBody(e.target.value)}
              placeholder="Write SMS…"
              onKeyDown={(e) => {
                if (e.key === "Enter" && smsTo.trim() && smsBody.trim()) {
                  invoke("send_sms", { address: smsTo.trim(), body: smsBody.trim() })
                    .then(() => {
                      setSmsBody("");
                      notify("info", "SMS queued for sending");
                    })
                    .catch((err) => notify("warn", String(err)));
                }
              }}
            />
          </div>
          <button
            className="m3-btn"
            style={{ alignSelf: "flex-end" }}
            disabled={!smsTo.trim() || !smsBody.trim()}
            onClick={() =>
              invoke("send_sms", { address: smsTo.trim(), body: smsBody.trim() })
                .then(() => {
                  setSmsBody("");
                  notify("info", "SMS queued for sending");
                })
                .catch((err) => notify("warn", String(err)))
            }
          >
            <Send size={14} /> Send
          </button>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 380, overflowY: "auto" }}>
          {(comms?.sms_messages ?? []).length === 0 ? (
            <div className="m3-muted">No SMS loaded yet — grant SMS permission on Android to sync automatically.</div>
          ) : (
            (comms?.sms_messages ?? []).map((m) => (
              <div
                key={m.id}
                className="m3-card tonal"
                style={{ padding: "10px 14px", gap: 4, cursor: "pointer" }}
                onClick={() => setSmsTo(m.address)}
              >
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5 }}>
                  <strong>{m.contact_name || m.address}</strong>
                  <span className="m3-muted m3-num">
                    {m.is_outgoing ? "Sent · " : ""}
                    {new Date(m.timestamp_ms).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                  </span>
                </div>
                <div className="m3-muted" style={{ color: "var(--md-text)" }}>{m.body}</div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
