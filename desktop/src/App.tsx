import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  Mail,
  Mic,
  Minus,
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
  Square,
  Trash2,
  Undo2,
  Usb,
  Volume2,
  Wifi,
  X,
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
  UpdateCheckResult,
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

function BridgerDroidLogo({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" fill="none">
      <rect x="0" y="0" width="100" height="100" rx="24" fill="#121420" />
      <path
        d="M 21 76 A 29 32 0 0 1 79 76"
        stroke="#727CF5"
        strokeWidth="13"
        strokeLinecap="round"
      />
      <path
        d="M 21 48 A 21 21 0 1 1 36 67"
        stroke="#121420"
        strokeWidth="20"
        strokeLinecap="round"
      />
      <path
        d="M 21 48 A 21 21 0 1 1 36 67"
        stroke="#FFFFFF"
        strokeWidth="13"
        strokeLinecap="round"
      />
    </svg>
  );
}

const TAB_META: Record<NavTab, { title: string; subtitle: string }> = {
  connect: {
    title: "Home",
    subtitle: "USB + LAN pairing, Wake-on-LAN MAC & quick shortcuts",
  },
  notifications: {
    title: "Notifications",
    subtitle: "Android & System alerts, discreet popup styles & per-app toggles",
  },
  clipboard: {
    title: "Clipboard & OTP",
    subtitle: "Two-way auto sync, custom retention & Ctrl+Shift+V auto-type",
  },
  gallery: {
    title: "Gallery",
    subtitle: "MediaStore photos & videos — 100% uncompressed originals",
  },
  files: {
    title: "ShareDrop & Files",
    subtitle: "Zero-install LAN portal & download folder picker",
  },
  dock: {
    title: "PC Dock & Audio",
    subtitle: "Decks (.bdeck), Core Audio mixer, RNNoise Mic, AudioRelay & Termux",
  },
  mirror: {
    title: "Multi Control & Cam",
    subtitle: "PC keyboard/mouse to phone, virtual camera & tab handoff",
  },
  health: {
    title: "Health & Logs",
    subtitle: "Firewall check, USB ADB booster & live logs",
  },
  settings: {
    title: "Settings",
    subtitle: "Appearance, background, auto-lock, updates & credits",
  },
};

function formatRetentionLabel(sec: number): string {
  if (sec <= 0) return "Never";
  if (sec < 120) return `${sec}s`;
  if (sec < 3600) return `${Math.round(sec / 60)} min`;
  if (sec < 86400) return `${Math.round(sec / 3600)} hr`;
  return `${Math.round(sec / 86400)} d`;
}

export function App() {
  const [tab, setTab] = useState<NavTab>("connect");
  const [snap, setSnap] = useState<DashboardSnapshot | null>(null);
  const [commsMini, setCommsMini] = useState<CommsSnapshotDto | null>(null);
  const [pairing, setPairing] = useState<PairingPayloadInfo | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [clipHistory, setClipHistory] = useState<ClipboardHistoryItem[]>([]);
  const [banner, setBanner] = useState<{ kind: "info" | "warn" | "err"; text: string } | null>(null);
  const [undoToast, setUndoToast] = useState<{ text: string; undo: () => void } | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  const [manualIp, setManualIp] = useState("");
  const [manualPort, setManualPort] = useState("53317");
  const [manualPin, setManualPin] = useState("");
  const [importJson, setImportJson] = useState("");

  const [clipSearch, setClipSearch] = useState("");
  const [draftClipText, setDraftClipText] = useState("");
  const [draftSensitive, setDraftSensitive] = useState(false);
  const [customRetentionMin, setCustomRetentionMin] = useState("60");
  const [customSensSec, setCustomSensSec] = useState("60");
  const [boostReport, setBoostReport] = useState<string[] | null>(null);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  const notify = useCallback((kind: "info" | "warn" | "err", text: string) => {
    setBanner({ kind, text });
  }, []);

  const runUpdateCheck = useCallback(async (silent = false) => {
    setCheckingUpdate(true);
    try {
      const res = await invoke<UpdateCheckResult>("check_for_updates");
      setUpdateInfo(res);
      if (!silent) {
        if (res.error) notify("warn", `Update check failed: ${res.error}`);
        else if (res.update_available) notify("info", `BridgerDroid v${res.latest_version} is available!`);
        else notify("info", `You are up to date (v${res.current_version}).`);
      }
    } catch (err) {
      if (!silent) notify("warn", String(err));
    } finally {
      setCheckingUpdate(false);
    }
  }, [notify]);

  useEffect(() => {
    if (snap?.settings.auto_update_check) {
      runUpdateCheck(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap?.settings.auto_update_check]);

  const notifyUndo = useCallback((text: string, undo: () => void) => {
    if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
    setUndoToast({ text, undo });
    undoTimerRef.current = window.setTimeout(() => setUndoToast(null), 8000);
  }, []);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
    };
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
      <div className="m3-window-titlebar" data-tauri-drag-region>
        <div className="m3-titlebar-left" data-tauri-drag-region>
          <BridgerDroidLogo size={20} />
          <span>BridgerDroid</span>
          <span className="m3-muted" style={{ fontSize: 11, fontWeight: 500 }}>
            v{snap?.app_version ?? "2.0.0"}
          </span>
        </div>
        <div className="m3-titlebar-controls">
          <button
            className="m3-win-btn"
            title="Minimize"
            onClick={() => invoke("window_minimize").catch(() => {})}
          >
            <Minus size={14} />
          </button>
          <button
            className="m3-win-btn"
            title="Maximize / Restore"
            onClick={() => invoke("window_toggle_maximize").catch(() => {})}
          >
            <Square size={11} />
          </button>
          <button
            className="m3-win-btn close"
            title="Hide to tray (keeps running in background)"
            onClick={() => invoke("window_close_to_tray").catch(() => {})}
          >
            <X size={14} />
          </button>
        </div>
      </div>

      <aside className="m3-rail">
        <div className="m3-brand" style={{ padding: "4px 6px 10px" }}>
          <BridgerDroidLogo size={38} />
          <div>
            <div className="m3-brand-title" style={{ fontSize: 16 }}>
              BridgerDroid
            </div>
            <div className="m3-muted" style={{ fontSize: 11 }}>
              v{snap?.app_version ?? "2.0.0"} · Connected Core
            </div>
          </div>
        </div>

        <div className="m3-rail-section">Overview</div>
        <button className={`m3-rail-item ${tab === "connect" ? "active" : ""}`} onClick={() => setTab("connect")}>
          <Link2 size={17} /> <span>Home &amp; Pair</span>
        </button>

        <div className="m3-rail-section">Continuity</div>
        <button className={`m3-rail-item ${tab === "notifications" ? "active" : ""}`} onClick={() => setTab("notifications")}>
          <Bell size={17} /> <span>Notifications</span>
          {notifCount > 0 && <span className="m3-rail-badge">{notifCount}</span>}
        </button>
        <button className={`m3-rail-item ${tab === "clipboard" ? "active" : ""}`} onClick={() => { setTab("clipboard"); refreshClipboard(); }}>
          <ClipboardCopy size={17} /> <span>Clipboard &amp; OTP</span>
        </button>
        <button className={`m3-rail-item ${tab === "gallery" ? "active" : ""}`} onClick={() => setTab("gallery")}>
          <ImageIcon size={17} /> <span>Phone Gallery</span>
        </button>
        <button className={`m3-rail-item ${tab === "files" ? "active" : ""}`} onClick={() => setTab("files")}>
          <Share2 size={17} /> <span>ShareDrop &amp; Files</span>
        </button>

        <div className="m3-rail-section">Controls</div>
        <button className={`m3-rail-item ${tab === "dock" ? "active" : ""}`} onClick={() => setTab("dock")}>
          <Sliders size={17} /> <span>PC Dock &amp; Audio</span>
        </button>
        <button className={`m3-rail-item ${tab === "mirror" ? "active" : ""}`} onClick={() => setTab("mirror")}>
          <MonitorSmartphone size={17} /> <span>Mirror &amp; Cam</span>
        </button>

        <div className="m3-rail-section">System</div>
        <button className={`m3-rail-item ${tab === "health" ? "active" : ""}`} onClick={() => { setTab("health"); refreshLogs(); }}>
          <HeartPulse size={17} /> <span>Health &amp; Logs</span>
        </button>
        <button className={`m3-rail-item ${tab === "settings" ? "active" : ""}`} onClick={() => setTab("settings")}>
          <SettingsIcon size={17} /> <span>Settings</span>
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
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 650, fontSize: 17, letterSpacing: "-0.015em" }}>
              {TAB_META[tab].title}
            </div>
            <div className="m3-topbar-sub">{TAB_META[tab].subtitle}</div>
          </div>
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
            {snap?.auto_lock_countdown_sec !== null && snap?.auto_lock_countdown_sec !== undefined && (
              <div className="m3-banner warn">
                <span>
                  Phone disconnected — Walk-Away Auto-Lock in <strong>{snap.auto_lock_countdown_sec}s</strong>
                </span>
                <button className="m3-btn tonal" onClick={() => invoke("cancel_auto_lock").then(refresh)}>
                  Cancel Lock
                </button>
              </div>
            )}
            {updateInfo?.update_available && (
              <div className="m3-banner">
                <span>
                  Update available: <strong>v{updateInfo.latest_version}</strong> (installed v{updateInfo.current_version})
                </span>
                <button
                  className="m3-btn"
                  style={{ padding: "6px 14px" }}
                  onClick={() => invoke("open_external_url", { url: updateInfo.release_url })}
                >
                  Download
                </button>
              </div>
            )}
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
                        Scan this QR code in BridgerDroid Android, or plug in USB with Debugging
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
                  <div className="m3-dock-grid quick-5">
                    <button className="m3-dock-tile" onClick={() => setTab("notifications")}>
                      <Bell size={18} />
                      <strong>All Notifications</strong>
                      <span className="m3-muted">{notifCount} active · Termux &amp; System</span>
                    </button>
                    <button className="m3-dock-tile" onClick={() => setTab("clipboard")}>
                      <ClipboardCopy size={18} />
                      <strong>Clipboard &amp; OTP</strong>
                      <span className="m3-muted">Auto 2-way sync &amp; retention</span>
                    </button>
                    <button className="m3-dock-tile" onClick={() => setTab("gallery")}>
                      <ImageIcon size={18} />
                      <strong>Phone Gallery</strong>
                      <span className="m3-muted">MediaStore photos &amp; drag</span>
                    </button>
                    <button className="m3-dock-tile" onClick={() => setTab("files")}>
                      <Share2 size={18} />
                      <strong>Web ShareDrop</strong>
                      <span className="m3-muted">iPhone / Mac / Guest QR</span>
                    </button>
                    <button className="m3-dock-tile" onClick={() => setTab("dock")}>
                      <Mic size={18} />
                      <strong>PC Dock &amp; Mic-Only</strong>
                      <span className="m3-muted">Audio mixer, macros &amp; mic</span>
                    </button>
                  </div>
                </div>

                <div className="m3-bento">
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
                </div>
              </>
            )}

            {tab === "notifications" && <NotificationsTab notify={notify} />}
            {tab === "gallery" && <GalleryTab notify={notify} />}
            {tab === "files" && (
              <ShareDropFilesTab notify={notify} defaultDlDir={snap?.download_dir ?? ""} />
            )}
            {tab === "dock" && <DockAudioTab notify={notify} notifyUndo={notifyUndo} />}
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
                      <span className="m3-muted">
                        Sensitive ({formatRetentionLabel(snap?.settings.clipboard_sensitive_expiry_sec ?? 60)} auto-expiry)
                      </span>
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

                {snap && (
                  <div className="m3-card tonal">
                    <div className="m3-card-head" style={{ flexWrap: "wrap" }}>
                      <strong>Clipboard Auto-Delete &amp; Retention</strong>
                      <span className="m3-muted" style={{ fontSize: 12 }}>
                        Normal: {formatRetentionLabel(snap.settings.clipboard_history_retention_sec)} · Sensitive:{" "}
                        {formatRetentionLabel(snap.settings.clipboard_sensitive_expiry_sec)}
                      </span>
                    </div>
                    <div className="m3-chips" style={{ flexWrap: "wrap" }}>
                      <span className="m3-muted" style={{ fontSize: 12, minWidth: 96 }}>Normal History:</span>
                      {[
                        { label: "Never", sec: 0 },
                        { label: "10 min", sec: 600 },
                        { label: "1 hr", sec: 3600 },
                        { label: "24 hr", sec: 86400 },
                        { label: "7 days", sec: 604800 },
                      ].map((opt) => (
                        <button
                          key={opt.sec}
                          className={`m3-swatch ${snap.settings.clipboard_history_retention_sec === opt.sec ? "active" : ""}`}
                          onClick={() =>
                            saveSettings({ ...snap.settings, clipboard_history_retention_sec: opt.sec })
                          }
                        >
                          {opt.label}
                        </button>
                      ))}
                      <input
                        type="number"
                        min={0}
                        style={{
                          width: 78,
                          borderRadius: 10,
                          border: "1px solid var(--md-outline)",
                          background: "var(--md-bg)",
                          color: "var(--md-text)",
                          padding: "4px 8px",
                        }}
                        value={customRetentionMin}
                        onChange={(e) => setCustomRetentionMin(e.target.value)}
                        title="Custom retention in minutes (0 = never delete)"
                      />
                      <button
                        className="m3-btn text"
                        onClick={() => {
                          const mins = Math.max(0, Number(customRetentionMin) || 0);
                          saveSettings({
                            ...snap.settings,
                            clipboard_history_retention_sec: Math.round(mins * 60),
                          });
                        }}
                      >
                        Set min
                      </button>
                    </div>
                    <div className="m3-chips" style={{ flexWrap: "wrap" }}>
                      <span className="m3-muted" style={{ fontSize: 12, minWidth: 96 }}>Sensitive / OTP:</span>
                      {[
                        { label: "Never", sec: 0 },
                        { label: "30s", sec: 30 },
                        { label: "60s", sec: 60 },
                        { label: "5 min", sec: 300 },
                      ].map((opt) => (
                        <button
                          key={opt.sec}
                          className={`m3-swatch ${snap.settings.clipboard_sensitive_expiry_sec === opt.sec ? "active" : ""}`}
                          onClick={() =>
                            saveSettings({ ...snap.settings, clipboard_sensitive_expiry_sec: opt.sec })
                          }
                        >
                          {opt.label}
                        </button>
                      ))}
                      <input
                        type="number"
                        min={0}
                        style={{
                          width: 78,
                          borderRadius: 10,
                          border: "1px solid var(--md-outline)",
                          background: "var(--md-bg)",
                          color: "var(--md-text)",
                          padding: "4px 8px",
                        }}
                        value={customSensSec}
                        onChange={(e) => setCustomSensSec(e.target.value)}
                        title="Custom sensitive expiry in seconds (0 = never delete)"
                      />
                      <button
                        className="m3-btn text"
                        onClick={() => {
                          const sec = Math.max(0, Number(customSensSec) || 0);
                          saveSettings({
                            ...snap.settings,
                            clipboard_sensitive_expiry_sec: Math.round(sec),
                          });
                        }}
                      >
                        Set sec
                      </button>
                    </div>
                  </div>
                )}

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
                          {item.is_sensitive
                            ? ` · Sensitive (${item.expires_unix ? formatRetentionLabel(snap?.settings.clipboard_sensitive_expiry_sec ?? 60) : "Kept"})`
                            : ""}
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
                            title="Delete item (Undo available)"
                            onClick={async () => {
                              const deleted = await invoke<ClipboardHistoryItem | null>(
                                "delete_clipboard_item",
                                { id: item.id }
                              );
                              refreshClipboard();
                              if (deleted) {
                                notifyUndo("Deleted clipboard item", () => {
                                  invoke("restore_clipboard_item", { item: deleted }).then(() => {
                                    refreshClipboard();
                                    notify("info", "Restored clipboard item.");
                                  });
                                });
                              }
                            }}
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
                <div className="m3-bento">
                <div className="m3-card">
                  <div className="m3-section-title" style={{ margin: 0 }}>Material You Appearance</div>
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

                <div className="m3-card">
                  <div className="m3-section-title" style={{ margin: 0 }}>Always-On Background &amp; Sync</div>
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
                      <div className="m3-muted">Copies OTPs &amp; enables Ctrl+Shift+V auto-type</div>
                    </div>
                    <button
                      className={`m3-switch ${snap.settings.otp_auto_copy ? "on" : ""}`}
                      onClick={() =>
                        saveSettings({ ...snap.settings, otp_auto_copy: !snap.settings.otp_auto_copy })
                      }
                    />
                  </div>
                  <div className="m3-row">
                    <div>
                      <strong>Connected / Disconnected Alerts</strong>
                      <div className="m3-muted">Notify on both PC &amp; phone when link connects or drops</div>
                    </div>
                    <button
                      className={`m3-switch ${snap.settings.connection_alerts_enabled ? "on" : ""}`}
                      onClick={() =>
                        saveSettings({
                          ...snap.settings,
                          connection_alerts_enabled: !snap.settings.connection_alerts_enabled,
                        })
                      }
                    />
                  </div>
                  <div className="m3-row">
                    <div>
                      <strong>Walk-Away Auto-Lock ({snap.settings.auto_lock_delay_sec}s)</strong>
                      <div className="m3-muted">Lock Windows automatically if phone disconnects unexpectedly</div>
                    </div>
                    <button
                      className={`m3-switch ${snap.settings.auto_lock_enabled ? "on" : ""}`}
                      onClick={() =>
                        saveSettings({ ...snap.settings, auto_lock_enabled: !snap.settings.auto_lock_enabled })
                      }
                    />
                  </div>
                  <div className="m3-row">
                    <div>
                      <strong>Multi Control Hotkey (Ctrl+Alt+P)</strong>
                      <div className="m3-muted">Toggle routing PC keyboard &amp; mouse to phone</div>
                    </div>
                    <button
                      className={`m3-switch ${snap.settings.multi_control_enabled ? "on" : ""}`}
                      onClick={() =>
                        saveSettings({
                          ...snap.settings,
                          multi_control_enabled: !snap.settings.multi_control_enabled,
                        })
                      }
                    />
                  </div>
                  <div className="m3-row">
                    <div>
                      <strong>Auto-Check GitHub Updates</strong>
                      <div className="m3-muted">Checks SenseGamein1/BridgerDroid releases quietly on launch</div>
                    </div>
                    <button
                      className={`m3-switch ${snap.settings.auto_update_check ? "on" : ""}`}
                      onClick={() =>
                        saveSettings({ ...snap.settings, auto_update_check: !snap.settings.auto_update_check })
                      }
                    />
                  </div>
                  {snap.host_mac_address && (
                    <div className="m3-muted m3-mono" style={{ fontSize: 11.5 }}>
                      Wake-on-LAN MAC (auto-shared with phone): {snap.host_mac_address}
                    </div>
                  )}
                </div>
                </div>

                <div className="m3-card">
                  <div className="m3-card-head" style={{ flexWrap: "wrap" }}>
                    <div className="m3-section-title" style={{ margin: 0 }}>
                      Clipboard History Retention
                    </div>
                    <span className="m3-muted" style={{ fontSize: 12 }}>
                      Normal: {formatRetentionLabel(snap.settings.clipboard_history_retention_sec)} · Sensitive:{" "}
                      {formatRetentionLabel(snap.settings.clipboard_sensitive_expiry_sec)}
                    </span>
                  </div>
                  <div className="m3-chips" style={{ flexWrap: "wrap" }}>
                    <span className="m3-muted" style={{ minWidth: 96 }}>Normal items:</span>
                    {[
                      { label: "Never Delete", sec: 0 },
                      { label: "10 min", sec: 600 },
                      { label: "1 hr", sec: 3600 },
                      { label: "24 hr", sec: 86400 },
                      { label: "7 days", sec: 604800 },
                    ].map((opt) => (
                      <button
                        key={opt.sec}
                        className={`m3-swatch ${snap.settings.clipboard_history_retention_sec === opt.sec ? "active" : ""}`}
                        onClick={() =>
                          saveSettings({ ...snap.settings, clipboard_history_retention_sec: opt.sec })
                        }
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <div className="m3-chips" style={{ flexWrap: "wrap" }}>
                    <span className="m3-muted" style={{ minWidth: 96 }}>Sensitive / OTP:</span>
                    {[
                      { label: "Never Delete", sec: 0 },
                      { label: "30s", sec: 30 },
                      { label: "60s", sec: 60 },
                      { label: "5 min", sec: 300 },
                    ].map((opt) => (
                      <button
                        key={opt.sec}
                        className={`m3-swatch ${snap.settings.clipboard_sensitive_expiry_sec === opt.sec ? "active" : ""}`}
                        onClick={() =>
                          saveSettings({ ...snap.settings, clipboard_sensitive_expiry_sec: opt.sec })
                        }
                      >
                        {opt.label}
                      </button>
                    ))}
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
                <div className="m3-card tonal">
                  <div className="m3-card-head" style={{ flexWrap: "wrap" }}>
                    <div>
                      <strong style={{ fontSize: 15 }}>
                        BridgerDroid v{snap.app_version} · Help, Feedback &amp; Credits
                      </strong>
                      <div className="m3-muted">
                        Created by <strong>Shreyansh Mishra</strong> · MIT Open Source
                      </div>
                      <div className="m3-muted">
                        Contact &amp; Feedback: <span className="m3-mono">sensegamein@gmail.com</span>
                      </div>
                    </div>
                    <div className="m3-chips" style={{ flexWrap: "wrap" }}>
                      <button
                        className="m3-btn"
                        onClick={() =>
                          invoke("open_external_url", {
                            url: `mailto:sensegamein@gmail.com?subject=BridgerDroid%20v${snap.app_version}%20Feedback`,
                          })
                        }
                      >
                        <Mail size={14} /> Email Creator
                      </button>
                      <button
                        className="m3-btn outlined"
                        onClick={() => {
                          navigator.clipboard?.writeText("sensegamein@gmail.com").catch(() => {});
                          notify("info", "Copied sensegamein@gmail.com");
                        }}
                      >
                        Copy Email
                      </button>
                      <button
                        className="m3-btn tonal"
                        disabled={checkingUpdate}
                        onClick={() => runUpdateCheck(false)}
                      >
                        <RefreshCw size={14} /> {checkingUpdate ? "Checking..." : "Check Updates"}
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        </main>
      </div>

      {commsMini?.whisper_pill && (
        <div
          className="m3-whisper-pill"
          style={{ width: commsMini.whisper_pill.width_px || 280 }}
        >
          {commsMini.whisper_pill.icon_data_url && (
            <img src={commsMini.whisper_pill.icon_data_url} alt="" />
          )}
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {commsMini.whisper_pill.title}
            </div>
            {commsMini.whisper_pill.body && (
              <div className="m3-muted" style={{ fontSize: 11, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {commsMini.whisper_pill.body}
              </div>
            )}
          </div>
        </div>
      )}

      {undoToast && (
        <div className="m3-snackbar" role="status">
          <span style={{ fontSize: 13.5 }}>{undoToast.text}</span>
          <button
            className="m3-btn tonal"
            style={{ padding: "6px 12px" }}
            onClick={() => {
              const fn = undoToast.undo;
              setUndoToast(null);
              if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
              fn();
            }}
          >
            <Undo2 size={14} /> Undo
          </button>
        </div>
      )}
    </div>
  );
}

export default App;
