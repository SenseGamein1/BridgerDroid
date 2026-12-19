import { useCallback, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Activity,
  BatteryCharging,
  Bell,
  Check,
  ClipboardCopy,
  HeartPulse,
  Image as ImageIcon,
  Keyboard,
  Laptop,
  Link2,
  MonitorSmartphone,
  Palette,
  PhoneCall,
  Pin,
  QrCode,
  RefreshCw,
  Send,
  Settings as SettingsIcon,
  Share2,
  Sliders,
  Smartphone,
  Trash2,
  Usb,
  Volume2,
  Wifi,
  Zap,
} from "lucide-react";
import { applyMaterialYouTheme, ACCENT_PRESETS } from "./theme";
import {
  DockAudioTab,
  GalleryTab,
  MirrorInputsTab,
  ShareDropFilesTab,
} from "./components/SecondaryTabs";
import { NotificationsTab } from "./components/NotificationsTab";
import type {
  AppSettings,
  ClipboardHistoryItem,
  CommsSnapshotDto,
  DashboardSnapshot,
  LogEntry,
  PairingPayloadInfo,
} from "./types";

type NavTab =
  | "connect"
  | "notifications"
  | "clipboard"
  | "gallery"
  | "files"
  | "dock"
  | "mirror"
  | "health"
  | "settings";

function BirdgerDroidLogo({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" fill="none">
      <rect x="2" y="2" width="96" height="96" rx="24" fill="#121420" />
      <path
        d="M 27 72 A 23 26 0 0 1 73 72"
        stroke="#727CF5"
        strokeWidth="11.5"
        strokeLinecap="round"
      />
      <path
        d="M 26 49 A 18.5 18.5 0 1 1 38 63.5"
        stroke="#121420"
        strokeWidth="18"
        strokeLinecap="round"
      />
      <path
        d="M 26 49 A 18.5 18.5 0 1 1 38 63.5"
        stroke="#FFFFFF"
        strokeWidth="11.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

const TAB_TITLES: Record<NavTab, string> = {
  connect: "Home & Pairing",
  notifications: "All Notifications (incl. Android System), Calls & SMS",
  clipboard: "Clipboard, History & OTP Auto-Type",
  gallery: "Native Phone Gallery",
  files: "ShareDrop Web Portal & File Transfers",
  dock: "Custom PC Dock, Core Audio Mixer & Power",
  mirror: "Screen Mirroring & Virtual Camera",
  health: "Permission Health, ADB Booster & Live Logs",
  settings: "Appearance, Background & Portability",
};

export function App() {
  const [tab, setTab] = useState<NavTab>("connect");
  const [snap, setSnap] = useState<DashboardSnapshot | null>(null);
  const [commsMini, setCommsMini] = useState<CommsSnapshotDto | null>(null);
  const [pairing, setPairing] = useState<PairingPayloadInfo | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [clipHistory, setClipHistory] = useState<ClipboardHistoryItem[]>([]);
  const [banner, setBanner] = useState<{ kind: "info" | "warn" | "err"; text: string } | null>(null);

  const [manualIp, setManualIp] = useState("");
  const [manualPort, setManualPort] = useState("53317");
  const [manualPin, setManualPin] = useState("");
  const [importJson, setImportJson] = useState("");

  const [clipSearch, setClipSearch] = useState("");
  const [draftClipText, setDraftClipText] = useState("");
  const [draftSensitive, setDraftSensitive] = useState(false);
  const [boostReport, setBoostReport] = useState<string[] | null>(null);

  const notify = useCallback((kind: "info" | "warn" | "err", text: string) => {
    setBanner({ kind, text });
  }, []);

  const refresh = useCallback(async () => {
    try {
      const data = await invoke<DashboardSnapshot>("get_dashboard_snapshot");
      setSnap(data);
    } catch (err) {
      setBanner({ kind: "err", text: `Status fetch failed: ${String(err)}` });
    }
  }, []);

  const refreshLogs = useCallback(async () => {
    try {
      setLogs(await invoke<LogEntry[]>("get_diagnostics_logs"));
    } catch {
      // ignore transient error
    }
  }, []);

  const refreshClipboard = useCallback(async () => {
    try {
      setClipHistory(await invoke<ClipboardHistoryItem[]>("get_clipboard_history"));
    } catch {
      // ignore transient error
    }
  }, []);

  const refreshQr = useCallback(async () => {
    try {
      setPairing(await invoke<PairingPayloadInfo>("generate_pairing_qr"));
    } catch (err) {
      setBanner({ kind: "err", text: `QR generation failed: ${String(err)}` });
    }
  }, []);

  useEffect(() => {
    refreshQr();
  }, [refreshQr]);

  useEffect(() => {
    refresh();
    refreshLogs();
    refreshClipboard();
    invoke<CommsSnapshotDto>("get_comms_snapshot").then(setCommsMini).catch(() => {});
    const timer = window.setInterval(() => {
      refresh();
      invoke<CommsSnapshotDto>("get_comms_snapshot").then(setCommsMini).catch(() => {});
      if (tab === "health") refreshLogs();
      if (tab === "clipboard") refreshClipboard();
    }, 1800);
    return () => window.clearInterval(timer);
  }, [refresh, refreshLogs, refreshClipboard, tab]);

  useEffect(() => {
    const theme = snap?.settings.theme ?? "system";
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const isDark = theme === "system" ? prefersDark : theme === "dark";
    const seedPref = snap?.settings.accent_seed ?? "system";
    const seedHex = seedPref === "system" ? snap?.system_accent_hex ?? "#727CF5" : seedPref;
    applyMaterialYouTheme(seedHex, isDark);
  }, [snap?.settings.theme, snap?.settings.accent_seed, snap?.system_accent_hex]);

  const filteredClips = useMemo(() => {
    if (!clipSearch.trim()) return clipHistory;
    const q = clipSearch.toLowerCase();
    return clipHistory.filter((c) => c.text.toLowerCase().includes(q));
  }, [clipHistory, clipSearch]);

  const saveSettings = async (next: AppSettings) => {
    try {
      await invoke("update_settings", { next });
      notify("info", "Preferences saved.");
      refresh();
    } catch (err) {
      notify("err", String(err));
    }
  };

  const handlePing = async () => {
    try {
      const rtt = await invoke<number>("test_connection_ping");
      notify("info", `Ping succeeded: ${rtt} ms round-trip`);
      refresh();
    } catch (err) {
      notify("warn", String(err));
    }
  };

  const handleBoostAdb = async () => {
    try {
      const res = await invoke<string[]>("boost_android_permissions", { serial: null });
      setBoostReport(res);
      notify("info", "ADB Permission Booster completed!");
    } catch (err) {
      notify("warn", String(err));
    }
  };

  const conn = snap?.connection;
  const otp = snap?.latest_otp;
  const notifCount = commsMini?.notifications.length ?? 0;
  const tel = commsMini?.telemetry;

  return (
    <div className="m3-scaffold">
      <aside className="m3-rail">
        <div className="m3-brand" style={{ padding: "4px 6px 12px" }}>
          <BirdgerDroidLogo size={34} />
          <div>
            <div className="m3-brand-title" style={{ fontSize: 16 }}>
              BirdgerDroid
            </div>
            <div className="m3-muted" style={{ fontSize: 11 }}>
              Always-On Continuity
            </div>
          </div>
        </div>

        <button className={`m3-rail-item ${tab === "connect" ? "active" : ""}`} onClick={() => setTab("connect")}>
          <Link2 size={17} /> Home &amp; Pair
        </button>
        <button className={`m3-rail-item ${tab === "notifications" ? "active" : ""}`} onClick={() => setTab("notifications")}>
          <Bell size={17} /> Notifications {notifCount > 0 ? `(${notifCount})` : ""}
        </button>
        <button className={`m3-rail-item ${tab === "clipboard" ? "active" : ""}`} onClick={() => { setTab("clipboard"); refreshClipboard(); }}>
          <ClipboardCopy size={17} /> Clipboard &amp; OTP
        </button>
        <button className={`m3-rail-item ${tab === "gallery" ? "active" : ""}`} onClick={() => setTab("gallery")}>
          <ImageIcon size={17} /> Phone Gallery
        </button>
        <button className={`m3-rail-item ${tab === "files" ? "active" : ""}`} onClick={() => setTab("files")}>
          <Share2 size={17} /> ShareDrop &amp; Files
        </button>
        <button className={`m3-rail-item ${tab === "dock" ? "active" : ""}`} onClick={() => setTab("dock")}>
          <Sliders size={17} /> PC Dock &amp; Audio
        </button>
        <button className={`m3-rail-item ${tab === "mirror" ? "active" : ""}`} onClick={() => setTab("mirror")}>
          <MonitorSmartphone size={17} /> Mirror &amp; Cam
        </button>
        <button className={`m3-rail-item ${tab === "health" ? "active" : ""}`} onClick={() => { setTab("health"); refreshLogs(); }}>
          <HeartPulse size={17} /> Health &amp; Logs
        </button>
        <button className={`m3-rail-item ${tab === "settings" ? "active" : ""}`} onClick={() => setTab("settings")}>
          <SettingsIcon size={17} /> Settings
        </button>

        <div className="m3-rail-foot">
          <strong>{snap?.device_name ?? "PC"}</strong>
          <span className="m3-mono">Port {snap?.listen_port ?? 53317}</span>
          <span>RAM: {snap ? `${snap.ram_mb.toFixed(1)} MB` : "--"}</span>
          <span>Startup: {snap?.launch_on_startup_active ? "Tray Auto-Start" : "Manual"}</span>
        </div>
      </aside>

      <div className="m3-main-col">
        <header className="m3-topbar">
          <div style={{ fontWeight: 600, fontSize: 15.5 }}>{TAB_TITLES[tab]}</div>
          <div className="m3-chips">
            <button className="m3-assist-chip" onClick={() => refresh()}>
              <Activity size={14} /> {snap ? `${snap.ram_mb.toFixed(1)} MB` : "--"}
            </button>
            <button
              className={`m3-assist-chip ${conn?.connected ? "connected" : ""}`}
              onClick={conn?.connected ? handlePing : refresh}
            >
              <span className={`m3-status-dot ${conn?.connected ? "" : "pulsing"}`} />
              {conn?.connected
                ? `${conn.peer_name} · ${conn.transport}${conn.rtt_ms !== null ? ` · ${conn.rtt_ms} ms` : ""}`
                : "Always Ready (USB / LAN)"}
            </button>
          </div>
        </header>

        <main className="m3-scroll">
          <div className="m3-container" key={tab}>
            {otp && (
              <div className="m3-otp-banner">
                <div>
                  <div style={{ fontSize: 12, fontWeight: 600 }}>
                    OTP Detected · {otp.sender} (auto-copied to clipboard)
                  </div>
                  <div className="m3-otp-code">{otp.code}</div>
                </div>
                <div className="m3-chips">
                  <button
                    className="m3-btn"
                    onClick={() =>
                      invoke("auto_type_otp", { code: otp.code })
                        .then(() => notify("info", "Auto-typed OTP into active window."))
                        .catch((e) => notify("warn", String(e)))
                    }
                  >
                    <Keyboard size={15} /> Auto-Type (Ctrl+Shift+V)
                  </button>
                  <button className="m3-btn text" onClick={() => invoke("dismiss_latest_otp").then(refresh)}>
                    Dismiss
                  </button>
                </div>
              </div>
            )}

            {banner && (
              <div className={`m3-banner ${banner.kind}`}>
                <span>{banner.text}</span>
                <button className="m3-btn text" onClick={() => setBanner(null)}>
                  Dismiss
                </button>
              </div>
            )}

            {tab === "connect" && (
              <>
                <div className={`m3-card ${conn?.connected ? "hero-connected" : "hero"}`}>
                  <div className="m3-card-head">
                    <h2 className="m3-title">
                      {conn?.connected ? <Smartphone size={18} /> : <Laptop size={18} />}
                      {conn?.connected ? `Connected to ${conn.peer_name}` : "Quick Pair"}
                    </h2>
                    {conn?.connected && (
                      <button className="m3-btn tonal" onClick={refreshQr}>
                        <QrCode size={15} /> Pair Another
                      </button>
                    )}
                  </div>

                  {conn?.connected ? (
                    <>
                      <div style={{ opacity: 0.92 }}>
                        Link: <strong>{conn.transport}</strong> · Latency:{" "}
                        <strong>{conn.rtt_ms !== null ? `${conn.rtt_ms} ms` : "measuring..."}</strong>
                      </div>

                      {tel && (
                        <div className="m3-stat-grid">
                          <div className="m3-stat-card" style={{ background: "rgba(255,255,255,0.12)" }}>
                            <span style={{ fontSize: 11.5, opacity: 0.8 }}>Battery</span>
                            <strong>
                              <BatteryCharging size={14} /> {tel.battery_pct}% {tel.is_charging ? "⚡" : ""}
                            </strong>
                          </div>
                          <div className="m3-stat-card" style={{ background: "rgba(255,255,255,0.12)" }}>
                            <span style={{ fontSize: 11.5, opacity: 0.8 }}>Wi-Fi</span>
                            <strong>{tel.wifi_rssi_dbm} dBm</strong>
                          </div>
                          <div className="m3-stat-card" style={{ background: "rgba(255,255,255,0.12)" }}>
                            <span style={{ fontSize: 11.5, opacity: 0.8 }}>Storage Free</span>
                            <strong>{(tel.storage_free_bytes / (1024 ** 3)).toFixed(1)} GB</strong>
                          </div>
                          <div className="m3-stat-card" style={{ background: "rgba(255,255,255,0.12)" }}>
                            <span style={{ fontSize: 11.5, opacity: 0.8 }}>Ringer</span>
                            <strong>{tel.ringer_mode.toUpperCase()}</strong>
                          </div>
                        </div>
                      )}

                      <div className="m3-chips" style={{ flexWrap: "wrap", marginTop: 4 }}>
                        <button
                          className="m3-btn"
                          onClick={() => invoke("find_phone", { ringStart: true, ringerMode: "normal" }).then(() => notify("info", "Ringing phone at max volume!"))}
                        >
                          <PhoneCall size={14} /> Ring My Phone
                        </button>
                        <button
                          className="m3-btn tonal"
                          onClick={() => invoke("find_phone", { ringStart: false, ringerMode: null })}
                        >
                          Stop Ring
                        </button>
                        <button
                          className="m3-btn outlined"
                          onClick={() => invoke("find_phone", { ringStart: false, ringerMode: "vibrate" })}
                        >
                          <Volume2 size={14} /> Vibrate
                        </button>
                        <button className="m3-btn outlined" onClick={handlePing}>
                          Ping
                        </button>
                        <button
                          className="m3-btn outlined"
                          onClick={() => invoke("disconnect_session").then(refresh)}
                        >
                          Disconnect
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="m3-muted">
                        Scan this QR code in BirdgerDroid Android, or plug in USB with Debugging
                        enabled. Auto-starts silently in tray after PC restarts.
                      </div>
                      {pairing && (
                        <div className="m3-qr-layout" style={{ marginTop: 4 }}>
                          <div className="m3-qr-frame" dangerouslySetInnerHTML={{ __html: pairing.qr_svg }} />
                          <div style={{ flex: 1, minWidth: 210 }}>
                            <div className="m3-muted">6-Digit Pairing PIN (5 min)</div>
                            <div className="m3-pin-pill">{pairing.pin}</div>
                            <div className="m3-muted">
                              LAN: <span className="m3-mono">{pairing.ips.join(", ") || "None"}</span> · Port{" "}
                              <span className="m3-mono">{pairing.port}</span>
                            </div>
                            <div style={{ marginTop: 12 }}>
                              <button className="m3-btn tonal" onClick={refreshQr}>
                                <RefreshCw size={14} /> New QR &amp; PIN
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>

                <div className="m3-card">
                  <h2 className="m3-title">Quick Launch Features</h2>
                  <div className="m3-dock-grid">
                    <button className="m3-dock-tile" onClick={() => setTab("notifications")}>
                      <Bell size={18} />
                      <strong>All Notifications</strong>
                      <span className="m3-muted">{notifCount} active incl. System</span>
                    </button>
                    <button className="m3-dock-tile" onClick={() => setTab("gallery")}>
                      <ImageIcon size={18} />
                      <strong>Phone Gallery</strong>
                      <span className="m3-muted">Photos, Videos &amp; Drag</span>
                    </button>
                    <button className="m3-dock-tile" onClick={() => setTab("files")}>
                      <Share2 size={18} />
                      <strong>Web ShareDrop</strong>
                      <span className="m3-muted">iPhone / Mac / Guest QR</span>
                    </button>
                    <button className="m3-dock-tile" onClick={() => setTab("dock")}>
                      <Sliders size={18} />
                      <strong>PC Dock &amp; Mixer</strong>
                      <span className="m3-muted">Per-app volume &amp; macros</span>
                    </button>
                  </div>
                </div>

                <div className="m3-card">
                  <div className="m3-card-head">
                    <h2 className="m3-title">
                      <Usb size={17} /> USB ADB Auto-Tunnel
                    </h2>
                    <button
                      className="m3-btn text"
                      onClick={() =>
                        invoke("probe_adb_devices").then(() => {
                          notify("info", "Probed USB ADB devices.");
                          refresh();
                        })
                      }
                    >
                      Probe USB
                    </button>
                  </div>
                  {snap?.adb_devices.length ? (
                    snap.adb_devices.map((d) => (
                      <div className="m3-row" key={d.serial}>
                        <div>
                          <strong>{d.model ?? d.serial}</strong>
                          <div className="m3-muted m3-mono">
                            {d.serial} · {d.state}
                          </div>
                        </div>
                        <span className={`m3-assist-chip ${d.reverse_active ? "connected" : ""}`}>
                          {d.reverse_active ? "Tunnel Active" : "Pending"}
                        </span>
                      </div>
                    ))
                  ) : (
                    <div className="m3-muted">No USB ADB device detected.</div>
                  )}
                </div>

                <div className="m3-card">
                  <h2 className="m3-title">
                    <Wifi size={17} /> Discovered LAN Peers &amp; Manual Pair
                  </h2>
                  {snap?.discovered_peers.map((p) => (
                    <div className="m3-row" key={p.device_id}>
                      <div>
                        <strong>{p.device_name}</strong>
                        <div className="m3-muted m3-mono">
                          {p.ip}:{p.port}
                        </div>
                      </div>
                      <button
                        className="m3-btn"
                        onClick={() =>
                          invoke("connect_to_peer", {
                            ip: p.ip,
                            port: p.port,
                            fp: p.fp,
                            pin: manualPin.trim() || null,
                          })
                            .then(() => notify("info", `Connected to ${p.device_name}`))
                            .catch((e) => notify("err", String(e)))
                        }
                      >
                        Connect
                      </button>
                    </div>
                  ))}
                  <div className="m3-fields-row">
                    <div className="m3-field" style={{ flex: 2 }}>
                      <label>Phone IP</label>
                      <input value={manualIp} onChange={(e) => setManualIp(e.target.value)} placeholder="192.168.1.50" />
                    </div>
                    <div className="m3-field" style={{ maxWidth: 96 }}>
                      <label>Port</label>
                      <input type="number" value={manualPort} onChange={(e) => setManualPort(e.target.value)} />
                    </div>
                    <div className="m3-field" style={{ maxWidth: 120 }}>
                      <label>PIN</label>
                      <input value={manualPin} onChange={(e) => setManualPin(e.target.value)} placeholder="123456" />
                    </div>
                    <button
                      className="m3-btn"
                      style={{ alignSelf: "flex-end" }}
                      onClick={() =>
                        invoke("connect_to_peer", {
                          ip: manualIp.trim(),
                          port: Number(manualPort) || 53317,
                          fp: null,
                          pin: manualPin.trim() || null,
                        })
                          .then(() => notify("info", "Connected!"))
                          .catch((e) => notify("err", String(e)))
                      }
                    >
                      Connect
                    </button>
                  </div>
                </div>
              </>
            )}

            {tab === "notifications" && <NotificationsTab notify={notify} />}
            {tab === "gallery" && <GalleryTab notify={notify} />}
            {tab === "files" && (
              <ShareDropFilesTab notify={notify} defaultDlDir={snap?.download_dir ?? ""} />
            )}
            {tab === "dock" && <DockAudioTab notify={notify} />}
            {tab === "mirror" && <MirrorInputsTab notify={notify} />}

            {tab === "clipboard" && (
              <>
                <div className="m3-card tonal">
                  <div className="m3-row">
                    <div style={{ flex: 1 }}>
                      <h2 className="m3-title">
                        <Zap size={17} /> 1-Click USB ADB Permission Booster
                      </h2>
                      <div className="m3-muted">
                        Grants background clipboard, overlay, ALL-notifications OTP listener &amp;
                        Doze battery whitelist in one click.
                      </div>
                    </div>
                    <button className="m3-btn" onClick={handleBoostAdb}>
                      Boost Phone Now
                    </button>
                  </div>
                  {boostReport && (
                    <div className="m3-mono" style={{ fontSize: 12 }}>
                      {boostReport.map((line, i) => (
                        <div key={i}>• {line}</div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="m3-card">
                  <h2 className="m3-title">
                    <Send size={17} /> Push Text or Link to Phone
                  </h2>
                  <textarea
                    className="m3-textarea"
                    rows={3}
                    placeholder="Type text/URL to send straight to Android clipboard..."
                    value={draftClipText}
                    onChange={(e) => setDraftClipText(e.target.value)}
                  />
                  <div className="m3-row">
                    <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <input
                        type="checkbox"
                        checked={draftSensitive}
                        onChange={(e) => setDraftSensitive(e.target.checked)}
                      />
                      <span className="m3-muted">Sensitive (60s auto-expiry)</span>
                    </label>
                    <button
                      className="m3-btn"
                      disabled={!draftClipText.trim()}
                      onClick={() =>
                        invoke("push_clipboard_text", {
                          text: draftClipText.trim(),
                          sensitive: draftSensitive,
                        })
                          .then(() => {
                            setDraftClipText("");
                            refreshClipboard();
                            notify("info", "Sent text to phone.");
                          })
                          .catch((e) => notify("warn", String(e)))
                      }
                    >
                      Push to Phone
                    </button>
                  </div>
                </div>

                <div className="m3-card">
                  <div className="m3-card-head">
                    <h2 className="m3-title">Clipboard History ({filteredClips.length})</h2>
                    <button
                      className="m3-btn text"
                      onClick={() => invoke("clear_clipboard_unpinned").then(refreshClipboard)}
                    >
                      Clear Unpinned
                    </button>
                  </div>
                  <div className="m3-field">
                    <input
                      value={clipSearch}
                      onChange={(e) => setClipSearch(e.target.value)}
                      placeholder="Search history..."
                    />
                  </div>
                  {filteredClips.map((item) => (
                    <div className="m3-card tonal" key={item.id} style={{ padding: "12px 14px", gap: 8 }}>
                      {item.kind === "image" && item.image_data_url ? (
                        <img src={item.image_data_url} alt={item.text} className="m3-clip-thumb" />
                      ) : (
                        <div style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{item.text}</div>
                      )}
                      <div className="m3-row" style={{ padding: 0 }}>
                        <span className="m3-muted">
                          {item.source === "pc" ? "From PC" : "From Phone"}
                          {item.is_sensitive ? " · Sensitive (60s)" : ""}
                          {item.pinned ? " · Pinned" : ""}
                        </span>
                        <div className="m3-chips">
                          <button
                            className="m3-btn outlined"
                            style={{ padding: "6px 12px" }}
                            onClick={() =>
                              invoke("copy_clipboard_item", { id: item.id }).then(() =>
                                notify("info", "Copied to Windows clipboard.")
                              )
                            }
                          >
                            <Check size={13} /> Copy
                          </button>
                          <button
                            className="m3-btn text"
                            onClick={() => invoke("toggle_clipboard_pin", { id: item.id }).then(refreshClipboard)}
                          >
                            <Pin size={14} />
                          </button>
                          <button
                            className="m3-btn text"
                            onClick={() => invoke("delete_clipboard_item", { id: item.id }).then(refreshClipboard)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {tab === "health" && (
              <>
                <div className="m3-card">
                  <div className="m3-row">
                    <div style={{ flex: 1 }}>
                      <strong>Windows Firewall (Private LAN)</strong>
                      <div className="m3-muted">{snap?.firewall.details}</div>
                    </div>
                    <div className="m3-chips">
                      <button className="m3-btn outlined" onClick={() => invoke("refresh_firewall_status").then(refresh)}>
                        Re-check
                      </button>
                      <button
                        className="m3-btn"
                        onClick={() =>
                          invoke<string>("configure_firewall")
                            .then((m) => notify("info", m))
                            .catch((e) => notify("warn", String(e)))
                        }
                      >
                        Configure
                      </button>
                    </div>
                  </div>
                </div>

                <div className="m3-card">
                  <div className="m3-row">
                    <div style={{ flex: 1 }}>
                      <strong>Android USB ADB Permission Booster</strong>
                      <div className="m3-muted">
                        One-click grant for ALL Notifications Listener, Background Clipboard,
                        Overlay &amp; One UI Doze battery whitelist.
                      </div>
                    </div>
                    <button className="m3-btn" onClick={handleBoostAdb}>
                      Boost via USB
                    </button>
                  </div>
                  {boostReport && (
                    <div className="m3-mono" style={{ fontSize: 12 }}>
                      {boostReport.map((line, i) => (
                        <div key={i}>• {line}</div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="m3-card">
                  <div className="m3-card-head">
                    <h2 className="m3-title">Live Rust Core Logs ({logs.length})</h2>
                    <button className="m3-btn text" onClick={() => invoke("clear_diagnostics_logs").then(refreshLogs)}>
                      Clear
                    </button>
                  </div>
                  <div className="m3-log-list">
                    {logs.slice().reverse().map((entry) => (
                      <div className={`m3-log-item ${entry.level}`} key={entry.id}>
                        {entry.timestamp} [{entry.level}] {entry.component}: {entry.message}
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}

            {tab === "settings" && snap && (
              <>
                <div className="m3-section-title">Material You Appearance</div>
                <div className="m3-card">
                  <div className="m3-row">
                    <div>
                      <strong>Theme Mode</strong>
                      <div className="m3-muted">Harmonized with live Windows 11 accent color</div>
                    </div>
                    <select
                      className="m3-select"
                      style={{ width: 136 }}
                      value={snap.settings.theme}
                      onChange={(e) => saveSettings({ ...snap.settings, theme: e.target.value })}
                    >
                      <option value="system">System</option>
                      <option value="light">Light</option>
                      <option value="dark">Dark</option>
                    </select>
                  </div>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
                      <Palette size={15} /> <strong>Dynamic Accent Palette</strong>
                    </div>
                    <div className="m3-swatch-row">
                      {ACCENT_PRESETS.map((preset) => {
                        const dotHex =
                          preset.id === "system" ? snap.system_accent_hex ?? preset.hex : preset.hex;
                        return (
                          <button
                            key={preset.id}
                            className={`m3-swatch ${snap.settings.accent_seed === preset.id ? "active" : ""}`}
                            onClick={() => saveSettings({ ...snap.settings, accent_seed: preset.id })}
                          >
                            <span className="m3-swatch-dot" style={{ backgroundColor: dotHex }} />
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="m3-section-title">Always-On Background &amp; Sync</div>
                <div className="m3-card">
                  <div className="m3-row">
                    <div>
                      <strong>Launch on Windows Startup (Minimized to Tray)</strong>
                      <div className="m3-muted">Runs automatically after PC restart with zero popups</div>
                    </div>
                    <button
                      className={`m3-switch ${snap.settings.launch_on_startup ? "on" : ""}`}
                      onClick={() =>
                        saveSettings({ ...snap.settings, launch_on_startup: !snap.settings.launch_on_startup })
                      }
                    />
                  </div>
                  <div className="m3-row">
                    <div>
                      <strong>Tray Hibernation</strong>
                      <div className="m3-muted">Unload WebView2 renderer when closed (~15–25 MB idle RAM)</div>
                    </div>
                    <button
                      className={`m3-switch ${snap.settings.tray_hibernation ? "on" : ""}`}
                      onClick={() =>
                        saveSettings({ ...snap.settings, tray_hibernation: !snap.settings.tray_hibernation })
                      }
                    />
                  </div>
                  <div className="m3-row">
                    <div>
                      <strong>Two-Way Clipboard Auto-Sync</strong>
                      <div className="m3-muted">Sync text &amp; images automatically when connected</div>
                    </div>
                    <button
                      className={`m3-switch ${snap.settings.clipboard_auto_sync ? "on" : ""}`}
                      onClick={() =>
                        saveSettings({ ...snap.settings, clipboard_auto_sync: !snap.settings.clipboard_auto_sync })
                      }
                    />
                  </div>
                  <div className="m3-row">
                    <div>
                      <strong>Auto-Copy Incoming Phone OTPs</strong>
                      <div className="m3-muted">Copies OTPs with 60s expiry &amp; enables Ctrl+Shift+V auto-type</div>
                    </div>
                    <button
                      className={`m3-switch ${snap.settings.otp_auto_copy ? "on" : ""}`}
                      onClick={() =>
                        saveSettings({ ...snap.settings, otp_auto_copy: !snap.settings.otp_auto_copy })
                      }
                    />
                  </div>
                </div>

                <div className="m3-section-title">Backup &amp; Portability</div>
                <div className="m3-card">
                  <div className="m3-chips" style={{ flexWrap: "wrap" }}>
                    <button
                      className="m3-btn outlined"
                      onClick={async () => {
                        setImportJson(await invoke<string>("export_settings_json"));
                        notify("info", "Settings JSON exported below.");
                      }}
                    >
                      Export JSON
                    </button>
                    <button
                      className="m3-btn outlined"
                      onClick={async () => {
                        await invoke("import_settings_json", { json: importJson });
                        notify("info", "Settings imported.");
                        refresh();
                      }}
                    >
                      Import JSON
                    </button>
                    <button
                      className="m3-btn danger"
                      onClick={async () => {
                        await invoke("reset_settings");
                        notify("info", "Settings reset.");
                        refresh();
                      }}
                    >
                      Reset Defaults
                    </button>
                  </div>
                  <textarea
                    className="m3-textarea m3-mono"
                    rows={5}
                    value={importJson}
                    onChange={(e) => setImportJson(e.target.value)}
                    placeholder="Exported or pasted settings JSON..."
                  />
                </div>
              </>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}

export default App;
