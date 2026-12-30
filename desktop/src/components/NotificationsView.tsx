import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Bell,
  BellOff,
  Copy,
  Download,
  ExternalLink,
  Image as ImageIcon,
  RefreshCw,
  Send,
  Shield,
  SlidersHorizontal,
  Star,
  Trash2,
  X,
} from "lucide-react";
import type { CommsSnapshotDto, NotificationPrefs, NotificationRecordDto, PeerCapabilitiesDto } from "../types";

type NotifyFn = (kind: "info" | "warn" | "err", text: string) => void;

const STYLE_MODES = [
  {
    id: "concise",
    label: "Concise / Short",
    desc: "App icon + sender + 1 short line. No images or clutter. Zero duplicates.",
    previewTitle: "WhatsApp · Alex",
    previewBody: "Are we still on for 7 PM?",
  },
  {
    id: "balanced",
    label: "Balanced",
    desc: "Contact avatar + full text + quick reply buttons.",
    previewTitle: "Alex",
    previewBody: "Are we still on for 7 PM? I booked the table.",
  },
  {
    id: "rich",
    label: "Rich",
    desc: "Threads, progress bars, inline hero image previews & app attribution.",
    previewTitle: "Alex · Weekend Plans",
    previewBody: "Booked for 7 PM!\nShared 2 photos in chat.",
  },
  {
    id: "private",
    label: "Private",
    desc: "App icon + app name only — hides all senders and text.",
    previewTitle: "WhatsApp",
    previewBody: "New notification",
  },
  {
    id: "whisper",
    label: "Whisper Pill",
    desc: "Ultra-compact floating bottom-right corner chip inside BridgerDroid.",
    previewTitle: "Alex",
    previewBody: "Still on for 7 PM?",
  },
] as const;

function normalizeStyle(raw: string): string {
  if (raw === "full" || raw === "rich") return "rich";
  if (raw === "balanced") return "balanced";
  if (raw === "discreet" || raw === "private") return "private";
  if (raw === "whisper") return "whisper";
  return "concise";
}

function fmtTime(ms: number): string {
  if (!ms) return "";
  const d = new Date(ms);
  const diff = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  const rel = diff < 60 ? "now" : diff < 3600 ? `${Math.floor(diff / 60)}m` : diff < 86400 ? `${Math.floor(diff / 3600)}h` : d.toLocaleDateString();
  return `${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · ${rel}`;
}

export function NotificationsView({
  notify,
  peerCaps,
  adbAttached,
}: {
  notify: NotifyFn;
  peerCaps?: PeerCapabilitiesDto | null;
  adbAttached?: boolean;
}) {
  const [comms, setComms] = useState<CommsSnapshotDto | null>(null);
  const [view, setView] = useState<"active" | "history">("active");
  const [filter, setFilter] = useState<"all" | "system" | "apps" | "ongoing" | "images" | "replies">("all");
  const [appFilterPkg, setAppFilterPkg] = useState("");
  const [search, setSearch] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [replyMap, setReplyMap] = useState<Record<string, string>>({});
  const [lightbox, setLightbox] = useState<NotificationRecordDto | null>(null);
  const [noiseDraft, setNoiseDraft] = useState("");
  const [matrixSearch, setMatrixSearch] = useState("");

  const load = () => {
    invoke<CommsSnapshotDto>("get_comms_snapshot").then(setComms).catch(() => {});
  };

  useEffect(() => {
    load();
    const id = window.setInterval(load, 1400);
    return () => window.clearInterval(id);
  }, []);

  const updatePrefs = (patch: Partial<NotificationPrefs>) => {
    if (!comms) return;
    invoke("update_notification_prefs", { prefs: { ...comms.prefs, ...patch } }).then(load);
  };

  const togglePkg = (field: "blocked_packages" | "muted_toast_packages" | "priority_packages", pkg: string) => {
    if (!comms) return;
    const cur = comms.prefs[field] ?? [];
    const next = cur.includes(pkg) ? cur.filter((p) => p !== pkg) : [...cur, pkg];
    updatePrefs({ [field]: next });
  };

  const appBuckets = useMemo(() => {
    const map = new Map<string, { pkg: string; name: string; icon: string | null; count: number }>();
    for (const n of comms?.notifications ?? []) {
      const ex = map.get(n.package_name);
      if (ex) {
        ex.count += 1;
        if (!ex.icon) ex.icon = n.app_icon_data_url || n.small_icon_data_url;
      } else {
        map.set(n.package_name, {
          pkg: n.package_name,
          name: n.app_name || n.package_name,
          icon: n.app_icon_data_url || n.small_icon_data_url,
          count: 1,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [comms?.notifications]);

  const knownApps = useMemo(() => {
    const map = new Map<string, { pkg: string; name: string; icon: string | null; count: number }>();
    for (const n of [...(comms?.notifications ?? []), ...(comms?.history ?? [])]) {
      const ex = map.get(n.package_name);
      if (ex) {
        ex.count += 1;
      } else {
        map.set(n.package_name, {
          pkg: n.package_name,
          name: n.app_name || n.package_name,
          icon: n.app_icon_data_url || n.small_icon_data_url,
          count: 1,
        });
      }
    }
    const q = matrixSearch.trim().toLowerCase();
    return Array.from(map.values())
      .filter((a) => !q || a.name.toLowerCase().includes(q) || a.pkg.toLowerCase().includes(q))
      .sort((a, b) => b.count - a.count);
  }, [comms?.notifications, comms?.history, matrixSearch]);

  const list = view === "history" ? comms?.history ?? [] : comms?.notifications ?? [];
  const filtered = useMemo(() => {
    return list.filter((n) => {
      if (view === "active" && appFilterPkg && n.package_name !== appFilterPkg) return false;
      if (filter === "system" && !n.is_system) return false;
      if (filter === "apps" && n.is_system) return false;
      if (filter === "ongoing" && !n.is_ongoing) return false;
      if (filter === "images" && !n.big_picture_data_url && !n.large_icon_data_url) return false;
      if (filter === "replies" && !n.actions.some((a) => a.supports_inline_reply)) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          n.app_name.toLowerCase().includes(q) ||
          n.title.toLowerCase().includes(q) ||
          n.text.toLowerCase().includes(q) ||
          n.package_name.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [list, view, appFilterPkg, filter, search]);

  const activeStyle = normalizeStyle(comms?.prefs.toast_privacy_style ?? "concise");
  const activeStyleMeta = STYLE_MODES.find((m) => m.id === activeStyle) ?? STYLE_MODES[0];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {peerCaps?.edition === "standard" && (
        <div className="m3-banner warn" style={{ justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
          <span>
            <Shield size={14} style={{ verticalAlign: "middle", marginRight: 6 }} />
            Phone is running <strong>Android Standard Edition</strong> (Play-Protect clean, no Notification Listener). Install the opt-in <strong>Full Edition APK</strong> for live Notification Mirroring &amp; OTP Auto-Type.
          </span>
          <button
            className="m3-btn tonal"
            style={{ padding: "5px 11px", fontSize: 12 }}
            onClick={() => invoke("open_external_url", { url: "https://github.com/SenseGamein1/BridgerDroid/releases/latest" })}
          >
            <ExternalLink size={12} /> Get Full APK
          </button>
        </div>
      )}
      {peerCaps?.edition === "full" && !peerCaps.notif_listener_enabled && (
        <div className="m3-banner warn" style={{ justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
          <span>
            <Bell size={14} style={{ verticalAlign: "middle", marginRight: 6 }} />
            Notification access is off on your phone — enable <strong>BridgerDroid</strong> under Android Notification Access{adbAttached ? " or click Boost via ADB." : " in the app's Health tab."}
          </span>
          {adbAttached && (
            <button
              className="m3-btn tonal"
              style={{ padding: "5px 11px", fontSize: 12 }}
              onClick={() =>
                invoke<string[]>("boost_android_permissions", { serial: null })
                  .then(() => notify("info", "Granted Notification Access via ADB!"))
                  .catch((e) => notify("warn", String(e)))
              }
            >
              Boost via ADB
            </button>
          )}
        </div>
      )}
      {comms?.auto_privacy_app && (
        <div className="m3-banner warn">
          <span>
            <Shield size={14} style={{ verticalAlign: "middle", marginRight: 6 }} />
            Auto-Privacy Shield active because <strong>{comms.auto_privacy_app}</strong> is running — popup text hidden.
          </span>
        </div>
      )}

      <div className="m3-card" style={{ gap: 10 }}>
        {/* Compact 2-row toolbar */}
        <div className="m3-card-head" style={{ flexWrap: "nowrap", gap: 8, alignItems: "center" }}>
          <div className="m3-chips" style={{ flexWrap: "nowrap", minWidth: 0 }}>
            <button
              className={`m3-swatch ${view === "active" ? "active" : ""}`}
              style={{ whiteSpace: "nowrap" }}
              onClick={() => setView("active")}
            >
              Active ({comms?.notifications.length ?? 0})
            </button>
            <button
              className={`m3-swatch ${view === "history" ? "active" : ""}`}
              style={{ whiteSpace: "nowrap" }}
              onClick={() => setView("history")}
            >
              History ({comms?.history.length ?? 0})
            </button>
            <span className="m3-mini-tag accent" style={{ whiteSpace: "nowrap" }}>{activeStyleMeta.label}</span>
          </div>

          <div className="m3-chips" style={{ flexWrap: "nowrap", flexShrink: 0 }}>
            <button
              className={`m3-btn ${comms?.prefs.dnd_enabled ? "" : "outlined"}`}
              style={{ padding: "6px 12px", fontSize: 12 }}
              title="Do Not Disturb — pause desktop notification popups (Priority apps still show)"
              onClick={() => {
                if (!comms) return;
                const next = !comms.prefs.dnd_enabled;
                updatePrefs({ dnd_enabled: next });
                notify("info", next ? "Do Not Disturb ON — notification popups paused" : "Do Not Disturb OFF — popups resumed");
              }}
            >
              <BellOff size={13} /> {comms?.prefs.dnd_enabled ? "DND ON" : "DND"}
            </button>
            <button
              className="m3-btn tonal"
              style={{ padding: "6px 12px", fontSize: 12 }}
              onClick={() => {
                invoke("send_test_notification", { style: activeStyle })
                  .then(() => notify("info", `Sent live ${activeStyleMeta.label} test alert`))
                  .catch((e) => notify("warn", String(e)));
              }}
            >
              <Bell size={13} /> Test
            </button>
            <button className="m3-btn outlined" style={{ padding: "6px 12px", fontSize: 12 }} onClick={() => setDrawerOpen(true)}>
              <SlidersHorizontal size={13} /> Rules
            </button>
            <button
              className="m3-btn outlined"
              style={{ padding: "6px 9px" }}
              title="Sync active notifications"
              onClick={() =>
                invoke("sync_notifications_from_phone")
                  .then(() => notify("info", "Synced active notifications"))
                  .catch((e) => notify("warn", String(e)))
              }
            >
              <RefreshCw size={13} />
            </button>
            {view === "active" ? (
              <button
                className="m3-btn danger"
                style={{ padding: "6px 12px", fontSize: 12 }}
                onClick={() =>
                  invoke("notification_dismiss_all")
                    .then(load)
                    .catch((e) => notify("warn", String(e)))
                }
              >
                <Trash2 size={13} /> Clear
              </button>
            ) : (
              <>
                <button
                  className="m3-btn outlined"
                  onClick={() =>
                    invoke<string>("export_notification_history_json").then((json) => {
                      navigator.clipboard?.writeText(json);
                      notify("info", "Copied notification history JSON to clipboard");
                    })
                  }
                >
                  <Download size={14} /> Export
                </button>
                <button className="m3-btn danger" onClick={() => invoke("clear_notification_history").then(load)}>
                  Clear History
                </button>
              </>
            )}
          </div>
        </div>

        <div className="m3-fields-row" style={{ alignItems: "center", gap: 8 }}>
          <input
            className="m3-select"
            style={{ maxWidth: 250 }}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search app, sender, text…"
          />
          <div className="m3-chips" style={{ flexWrap: "wrap" }}>
            {(["all", "apps", "system", "ongoing", "images", "replies"] as const).map((f) => (
              <button
                key={f}
                className={`m3-swatch ${filter === f ? "active" : ""}`}
                style={{ textTransform: "capitalize" }}
                onClick={() => setFilter(f)}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        {view === "active" && appBuckets.length > 0 && (
          <div className="m3-notif-app-strip">
            <button
              className={`m3-notif-app-pill ${appFilterPkg === "" ? "active" : ""}`}
              onClick={() => setAppFilterPkg("")}
            >
              All apps
            </button>
            {appBuckets.slice(0, 12).map((b) => (
              <button
                key={b.pkg}
                className={`m3-notif-app-pill ${appFilterPkg === b.pkg ? "active" : ""}`}
                onClick={() => setAppFilterPkg(appFilterPkg === b.pkg ? "" : b.pkg)}
              >
                {b.icon && <img src={b.icon} alt="" />}
                <span>{b.name}</span>
                <span className="m3-num" style={{ opacity: 0.72 }}>{b.count}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="m3-card tonal" style={{ textAlign: "center", padding: 38, alignItems: "center", gap: 10 }}>
          <svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="var(--md-primary)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: 0.7 }}>
            <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
            <path d="M13.73 21a2 2 0 0 1-3.46 0" />
          </svg>
          <div style={{ fontWeight: 600, fontSize: 15 }}>All quiet right now</div>
          <span className="m3-muted" style={{ maxWidth: 380 }}>
            Incoming Android notifications appear here strictly once — zero duplicate iconless twins.
          </span>
          <div className="m3-chips">
            <button
              className="m3-btn tonal"
              onClick={() => {
                invoke("send_test_notification", { style: activeStyle });
                notify("info", `Sent live ${activeStyleMeta.label} test toast`);
              }}
            >
              <Bell size={14} /> Send Test Toast
            </button>
            <button className="m3-btn outlined" onClick={() => setDrawerOpen(true)}>
              <SlidersHorizontal size={14} /> Privacy Controls
            </button>
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {filtered.map((n) => {
            const isPriority = comms?.prefs.priority_packages.includes(n.package_name) ?? false;
            const isMuted = comms?.prefs.muted_toast_packages.includes(n.package_name) ?? false;
            const mainImg = n.large_icon_data_url || n.app_icon_data_url || n.small_icon_data_url;
            const badgeImg =
              n.large_icon_data_url && (n.app_icon_data_url || n.small_icon_data_url)
                ? n.app_icon_data_url || n.small_icon_data_url
                : null;
            const pct = n.progress_max > 0 ? Math.min(100, Math.round((n.progress_current / n.progress_max) * 100)) : 0;

            return (
              <div
                key={`${view}_${n.key}`}
                className="m3-card tonal"
                style={{
                  padding: "13px 16px",
                  gap: 9,
                  borderLeft: n.accent_color_hex
                    ? `3px solid ${n.accent_color_hex}`
                    : isPriority
                    ? "3px solid var(--md-primary)"
                    : undefined,
                }}
              >
                <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
                  <div className="m3-notif-icon">
                    {mainImg ? (
                      <img src={mainImg} alt={n.app_name} className={`m3-notif-main-img ${n.large_icon_data_url ? "circle" : ""}`} />
                    ) : (
                      <Bell size={18} />
                    )}
                    {badgeImg && (
                      <span className="m3-notif-sub-badge">
                        <img src={badgeImg} alt="" />
                      </span>
                    )}
                  </div>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                      <strong>{n.app_name}</strong>
                      {n.is_system && <span className="m3-mini-tag">System</span>}
                      {n.is_ongoing && <span className="m3-mini-tag">Live</span>}
                      {isPriority && <span className="m3-mini-tag accent">★ Priority</span>}
                      <span className="m3-muted m3-num" style={{ fontSize: 11.5 }}>{fmtTime(n.post_time_ms)}</span>
                    </div>
                    {n.title && <div style={{ fontWeight: 600, marginTop: 2 }}>{n.title}</div>}
                    {n.message_lines.length > 0 ? (
                      <div className="m3-notif-threads" style={{ marginTop: 5 }}>
                        {n.message_lines.map((line, i) => (
                          <div key={i}>{line}</div>
                        ))}
                      </div>
                    ) : (
                      (n.text || n.sub_text) && (
                        <div className="m3-muted" style={{ whiteSpace: "pre-wrap", color: "var(--md-text)", opacity: 0.88 }}>
                          {n.text || n.sub_text}
                        </div>
                      )
                    )}
                    {(n.progress_max > 0 || n.progress_indeterminate) && (
                      <div className={`m3-notif-progress ${n.progress_indeterminate ? "indeterminate" : ""}`} style={{ marginTop: 6 }}>
                        <div style={{ width: n.progress_indeterminate ? undefined : `${pct}%` }} />
                      </div>
                    )}
                    {n.big_picture_data_url && (comms?.prefs.show_big_picture_in_hub ?? true) && (
                      <img
                        src={n.big_picture_data_url}
                        alt="Notification preview"
                        className="m3-notif-bigpic"
                        style={{ marginTop: 8 }}
                        onClick={() => setLightbox(n)}
                      />
                    )}
                  </div>

                  <div style={{ display: "flex", gap: 3, flexShrink: 0 }}>
                    <button
                      className="m3-win-btn"
                      title={isPriority ? "Remove priority" : "Mark priority"}
                      onClick={() => togglePkg("priority_packages", n.package_name)}
                    >
                      <Star size={14} fill={isPriority ? "currentColor" : "none"} />
                    </button>
                    <button
                      className="m3-win-btn"
                      title={isMuted ? "Unmute Windows toast" : "Mute Windows toast for this app"}
                      onClick={() => togglePkg("muted_toast_packages", n.package_name)}
                    >
                      <BellOff size={14} style={{ opacity: isMuted ? 1 : 0.55 }} />
                    </button>
                    {view === "active" && n.is_clearable && (
                      <button
                        className="m3-win-btn close"
                        title="Dismiss on PC & Phone"
                        onClick={() =>
                          invoke("notification_action", { key: n.key, actionKey: "__dismiss__", replyText: "" }).then(load)
                        }
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                </div>

                {view === "active" && n.actions.length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8, paddingLeft: 54 }}>
                    {n.actions.map((a) =>
                      a.supports_inline_reply ? (
                        <div key={a.action_key} style={{ display: "flex", gap: 6, flex: 1, minWidth: 220 }}>
                          <input
                            className="m3-select"
                            style={{ padding: "6px 11px", fontSize: 12.5 }}
                            placeholder={`Reply (${a.title})…`}
                            value={replyMap[`${n.key}|${a.action_key}`] ?? ""}
                            onChange={(e) => setReplyMap((m) => ({ ...m, [`${n.key}|${a.action_key}`]: e.target.value }))}
                          />
                          <button
                            className="m3-btn tonal"
                            style={{ padding: "6px 12px", fontSize: 12 }}
                            onClick={() => {
                              const text = replyMap[`${n.key}|${a.action_key}`] ?? "";
                              if (!text.trim()) return;
                              invoke("notification_action", { key: n.key, actionKey: a.action_key, replyText: text })
                                .then(() => {
                                  setReplyMap((m) => ({ ...m, [`${n.key}|${a.action_key}`]: "" }));
                                  notify("info", `Replied to ${n.app_name}`);
                                })
                                .catch((e) => notify("warn", String(e)));
                            }}
                          >
                            <Send size={13} /> Send
                          </button>
                        </div>
                      ) : (
                        <button
                          key={a.action_key}
                          className="m3-btn outlined"
                          style={{ padding: "5px 12px", fontSize: 12 }}
                          onClick={() =>
                            invoke("notification_action", { key: n.key, actionKey: a.action_key, replyText: "" }).then(load)
                          }
                        >
                          {a.title}
                        </button>
                      )
                    )}
                    {(n.big_picture_data_url || n.large_icon_data_url) && (
                      <>
                        <button
                          className="m3-btn text"
                          style={{ fontSize: 12 }}
                          onClick={() =>
                            invoke("copy_notification_image", { key: n.key })
                              .then(() => notify("info", "Copied image"))
                              .catch((e) => notify("warn", String(e)))
                          }
                        >
                          <Copy size={13} /> Image
                        </button>
                        <button
                          className="m3-btn text"
                          style={{ fontSize: 12 }}
                          onClick={() => invoke("open_notification_image", { key: n.key }).catch(() => {})}
                        >
                          <ExternalLink size={13} /> Open
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Right Slide-Over Rules & Privacy Drawer */}
      {drawerOpen && comms && (
        <div className="m3-drawer-backdrop" onClick={() => setDrawerOpen(false)}>
          <div className="m3-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="m3-drawer-sticky-head">
              <div className="m3-card-head">
                <div>
                  <h2 className="m3-title">Rules &amp; Privacy</h2>
                  <span className="m3-muted" style={{ fontSize: 12 }}>
                    Single-choice popup mode — guarantees 1 alert = 1 toast.
                  </span>
                </div>
                <button className="m3-win-btn" onClick={() => setDrawerOpen(false)}>
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className="m3-card tonal" style={{ gap: 8, border: comms.prefs.ultra_privacy_mode ? "1.5px solid var(--md-primary)" : undefined }}>
              <div className="m3-row" style={{ padding: 0 }}>
                <div>
                  <strong style={{ fontSize: 13 }}>Ultra-Private Popups (1-Click Shield)</strong>
                  <div className="m3-muted" style={{ fontSize: 11.5 }}>
                    No logo, no avatar, minimal text — just &quot;1 new notification&quot; + only what you allow below.
                  </div>
                </div>
                <button
                  className={`m3-switch ${comms.prefs.ultra_privacy_mode ? "on" : ""}`}
                  onClick={() => updatePrefs({ ultra_privacy_mode: !comms.prefs.ultra_privacy_mode })}
                />
              </div>
              {comms.prefs.ultra_privacy_mode && (
                <>
                  <div className="m3-row" style={{ padding: "2px 0" }}>
                    <span style={{ fontSize: 12 }}>Show app name (e.g. WhatsApp)</span>
                    <button
                      className={`m3-switch ${comms.prefs.privacy_show_app_name ? "on" : ""}`}
                      onClick={() => updatePrefs({ privacy_show_app_name: !comms.prefs.privacy_show_app_name })}
                    />
                  </div>
                  <div className="m3-row" style={{ padding: "2px 0" }}>
                    <span style={{ fontSize: 12 }}>Show sender name</span>
                    <button
                      className={`m3-switch ${comms.prefs.privacy_show_sender ? "on" : ""}`}
                      onClick={() => updatePrefs({ privacy_show_sender: !comms.prefs.privacy_show_sender })}
                    />
                  </div>
                  <div className="m3-row" style={{ padding: "2px 0" }}>
                    <span style={{ fontSize: 12 }}>Show short preview snippet</span>
                    <button
                      className={`m3-switch ${comms.prefs.privacy_show_snippet ? "on" : ""}`}
                      onClick={() => updatePrefs({ privacy_show_snippet: !comms.prefs.privacy_show_snippet })}
                    />
                  </div>
                  {comms.prefs.privacy_show_snippet && (
                    <div className="m3-chips" style={{ flexWrap: "wrap" }}>
                      {[0, 15, 24, 40, 80].map((len) => (
                        <button
                          key={len}
                          className={`m3-mini-tag ${comms.prefs.privacy_snippet_chars === len ? "accent" : ""}`}
                          onClick={() => updatePrefs({ privacy_snippet_chars: len })}
                        >
                          {len === 0 ? "No text" : `${len} chars`}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
              <div className="m3-row" style={{ padding: "2px 0" }}>
                <span style={{ fontSize: 12 }}>Hide logo on ALL popups</span>
                <button
                  className={`m3-switch ${comms.prefs.privacy_hide_logo ? "on" : ""}`}
                  onClick={() => updatePrefs({ privacy_hide_logo: !comms.prefs.privacy_hide_logo })}
                />
              </div>
            </div>

            <div className="m3-card tonal" style={{ gap: 8 }}>
              <strong style={{ fontSize: 12.5 }}>Popup Style Mode</strong>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {STYLE_MODES.map((m) => (
                  <button
                    key={m.id}
                    className={`m3-style-option ${activeStyle === m.id ? "active" : ""}`}
                    onClick={() => updatePrefs({ toast_privacy_style: m.id })}
                  >
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{m.label}</div>
                    <div className="m3-muted" style={{ fontSize: 11.5 }}>{m.desc}</div>
                  </button>
                ))}
              </div>

              <div className="m3-toast-preview">
                <div style={{ fontSize: 10.5, opacity: 0.7, marginBottom: 4 }}>LIVE PREVIEW</div>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  {!comms.prefs.ultra_privacy_mode && !comms.prefs.privacy_hide_logo && comms.prefs.toast_show_source_icon && (
                    <div style={{ width: 28, height: 28, borderRadius: 8, background: "var(--md-primary-container)", display: "grid", placeItems: "center", flexShrink: 0 }}>
                      <Bell size={14} />
                    </div>
                  )}
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 12.5 }}>
                      {comms.prefs.ultra_privacy_mode
                        ? comms.prefs.privacy_show_app_name ? "WhatsApp · 1 new notification" : "1 new notification"
                        : activeStyleMeta.previewTitle}
                    </div>
                    <div className="m3-muted" style={{ fontSize: 11.5, whiteSpace: "pre-line" }}>
                      {comms.prefs.ultra_privacy_mode
                        ? [
                            comms.prefs.privacy_show_sender ? "Alex" : "",
                            comms.prefs.privacy_show_snippet && comms.prefs.privacy_snippet_chars > 0
                              ? "Are we still on for 7 PM tonight?".slice(0, comms.prefs.privacy_snippet_chars)
                              : "",
                          ].filter(Boolean).join(": ") || "(No content shown)"
                        : comms.prefs.privacy_hide_body_in_toasts
                        ? "Hidden by Privacy Shield"
                        : activeStyleMeta.previewBody}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="m3-card tonal" style={{ gap: 8, border: comms.prefs.dnd_enabled ? "1.5px solid var(--md-primary)" : undefined }}>
              <strong style={{ fontSize: 12.5 }}>Popup Delivery &amp; Do Not Disturb</strong>
              <div className="m3-row" style={{ padding: "2px 0" }}>
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 500 }}>Show Windows notification popups</div>
                  <div className="m3-muted" style={{ fontSize: 11 }}>Turn off to collect alerts in this hub silently with zero popups.</div>
                </div>
                <button
                  className={`m3-switch ${comms.prefs.win_toasts_enabled ? "on" : ""}`}
                  onClick={() => updatePrefs({ win_toasts_enabled: !comms.prefs.win_toasts_enabled })}
                />
              </div>
              <div className="m3-row" style={{ padding: "2px 0" }}>
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 500 }}>Do Not Disturb (pause popups)</div>
                  <div className="m3-muted" style={{ fontSize: 11 }}>Suppresses desktop popups except Priority apps starred in Per-App Rules.</div>
                </div>
                <button
                  className={`m3-switch ${comms.prefs.dnd_enabled ? "on" : ""}`}
                  onClick={() => updatePrefs({ dnd_enabled: !comms.prefs.dnd_enabled })}
                />
              </div>
              <div className="m3-row" style={{ padding: "2px 0" }}>
                <span style={{ fontSize: 12 }}>Also sync DND state to Android phone</span>
                <button
                  className={`m3-switch ${comms.prefs.dnd_sync_to_phone ? "on" : ""}`}
                  onClick={() => updatePrefs({ dnd_sync_to_phone: !comms.prefs.dnd_sync_to_phone })}
                />
              </div>

              <div style={{ borderTop: "1px solid var(--md-outline-variant)", paddingTop: 8, marginTop: 2, display: "flex", flexDirection: "column", gap: 6 }}>
                <strong style={{ fontSize: 12 }}>No notification popups when…</strong>
                <span className="m3-muted" style={{ fontSize: 11 }}>
                  All off by default — pick only the situations where you want popups hidden.
                </span>
                {(
                  [
                    ["suppress_popups_fullscreen", "Fullscreen app or game is active"],
                    ["suppress_popups_when_focused", "BridgerDroid window is open & focused"],
                    ["suppress_popups_screen_share", "Screen-sharing / call app (OBS, Zoom, Teams) is running"],
                    ["suppress_popups_quiet_hours", "Quiet Hours schedule is active"],
                  ] as const
                ).map(([key, label]) => (
                  <div className="m3-row" key={key} style={{ padding: "2px 0" }}>
                    <span style={{ fontSize: 12 }}>{label}</span>
                    <button
                      className={`m3-switch ${comms.prefs[key] ? "on" : ""}`}
                      onClick={() =>
                        updatePrefs(
                          key === "suppress_popups_quiet_hours" && !comms.prefs[key]
                            ? { [key]: true, quiet_hours_enabled: true }
                            : { [key]: !comms.prefs[key] }
                        )
                      }
                    />
                  </div>
                ))}
                {(comms.prefs.quiet_hours_enabled || comms.prefs.suppress_popups_quiet_hours) && (
                  <div className="m3-row" style={{ padding: "4px 0", gap: 8 }}>
                    <span style={{ fontSize: 11.5 }} className="m3-muted">Quiet Hours</span>
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <select
                        className="m3-select"
                        style={{ padding: "3px 6px", fontSize: 11.5 }}
                        value={comms.prefs.quiet_hours_start_hour}
                        onChange={(e) => updatePrefs({ quiet_hours_enabled: true, quiet_hours_start_hour: Number(e.target.value) })}
                      >
                        {Array.from({ length: 24 }, (_, h) => (
                          <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>
                        ))}
                      </select>
                      <span className="m3-muted" style={{ fontSize: 11 }}>to</span>
                      <select
                        className="m3-select"
                        style={{ padding: "3px 6px", fontSize: 11.5 }}
                        value={comms.prefs.quiet_hours_end_hour}
                        onChange={(e) => updatePrefs({ quiet_hours_enabled: true, quiet_hours_end_hour: Number(e.target.value) })}
                      >
                        {Array.from({ length: 24 }, (_, h) => (
                          <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="m3-card tonal" style={{ gap: 6 }}>
              <strong style={{ fontSize: 12.5 }}>Behavior Toggles</strong>
              {(
                [
                  ["mirror_system_notifications", "Include Android & Samsung system alerts"],
                  ["mirror_ongoing_notifications", "Mirror ongoing / live alerts"],
                  ["mirror_silent_notifications", "Mirror silent notifications"],
                  ["filter_input_method_notifications", "Filter keyboard switcher noise"],
                  ["show_images_in_toasts", "Show big pictures in Rich popups"],
                  ["show_big_picture_in_hub", "Show big pictures in Hub"],
                  ["inline_reply_in_toasts", "Inline quick replies in Balanced/Rich"],
                  ["privacy_hide_body_in_toasts", "Always hide message text in popups"],
                  ["toast_show_source_icon", "Show app icon badge"],
                  ["toast_silent", "Silent popups (no sound)"],
                  ["quiet_hours_enabled", "Quiet Hours (mute popup sound during schedule)"],
                  ["auto_pause_media_on_call", "Pause active PC media on call"],
                  ["auto_resume_media_after_call", "Resume only if BridgerDroid paused it"],
                  ["battery_alerts_enabled", "Battery Guardian & overheat alerts"],
                ] as const
              ).map(([key, label]) => (
                <div className="m3-row" key={key} style={{ padding: "4px 0" }}>
                  <span style={{ fontSize: 12.5 }}>{label}</span>
                  <button
                    className={`m3-switch ${comms.prefs[key] ? "on" : ""}`}
                    onClick={() => updatePrefs({ [key]: !comms.prefs[key] })}
                  />
                </div>
              ))}
            </div>

            <div className="m3-card tonal" style={{ gap: 8 }}>
              <strong style={{ fontSize: 12.5 }}>Filter Keywords (keyboard/USB noise)</strong>
              <div style={{ display: "flex", gap: 6 }}>
                <input
                  className="m3-select"
                  value={noiseDraft}
                  onChange={(e) => setNoiseDraft(e.target.value)}
                  placeholder="e.g. select keyboard"
                />
                <button
                  className="m3-btn tonal"
                  onClick={() => {
                    const kw = noiseDraft.trim().toLowerCase();
                    if (!kw || comms.prefs.noise_keywords.includes(kw)) return;
                    updatePrefs({ noise_keywords: [...comms.prefs.noise_keywords, kw] });
                    setNoiseDraft("");
                  }}
                >
                  Add
                </button>
              </div>
              <div className="m3-chips" style={{ flexWrap: "wrap" }}>
                {comms.prefs.noise_keywords.map((kw) => (
                  <button
                    key={kw}
                    className="m3-swatch"
                    style={{ fontSize: 11.5 }}
                    onClick={() =>
                      updatePrefs({ noise_keywords: comms.prefs.noise_keywords.filter((x) => x !== kw) })
                    }
                  >
                    {kw} ×
                  </button>
                ))}
              </div>
            </div>

            <div className="m3-card tonal" style={{ gap: 8 }}>
              <strong style={{ fontSize: 12.5 }}>Per-App Quick Controls</strong>
              <input
                className="m3-select"
                value={matrixSearch}
                onChange={(e) => setMatrixSearch(e.target.value)}
                placeholder="Filter seen apps…"
              />
              <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 240, overflowY: "auto" }}>
                {knownApps.slice(0, 30).map((a) => {
                  const blocked = comms.prefs.blocked_packages.includes(a.pkg);
                  const muted = comms.prefs.muted_toast_packages.includes(a.pkg);
                  const prio = comms.prefs.priority_packages.includes(a.pkg);
                  return (
                    <div className="m3-app-toggle-row" key={a.pkg}>
                      {a.icon ? <img src={a.icon} alt="" /> : <Bell size={18} />}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 12.5, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {a.name}
                        </div>
                        <div className="m3-muted" style={{ fontSize: 10.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {a.pkg}
                        </div>
                      </div>
                      <button
                        className={`m3-mini-tag ${prio ? "accent" : ""}`}
                        onClick={() => togglePkg("priority_packages", a.pkg)}
                      >
                        ★
                      </button>
                      <button
                        className={`m3-mini-tag ${muted ? "warn" : ""}`}
                        onClick={() => togglePkg("muted_toast_packages", a.pkg)}
                      >
                        Mute
                      </button>
                      <button
                        className={`m3-mini-tag ${blocked ? "err" : ""}`}
                        onClick={() => togglePkg("blocked_packages", a.pkg)}
                      >
                        {blocked ? "Off" : "On"}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="m3-drawer-sticky-foot">
              <button
                className="m3-btn"
                style={{ width: "100%", justifyContent: "center" }}
                onClick={() => {
                  invoke("send_test_notification", { style: activeStyle });
                  notify("info", `Triggered ${activeStyleMeta.label} toast preview`);
                }}
              >
                <Bell size={14} /> Send Live Test Toast
              </button>
            </div>
          </div>
        </div>
      )}

      {lightbox && (lightbox.big_picture_data_url || lightbox.large_icon_data_url) && (
        <div className="m3-lightbox" onClick={() => setLightbox(null)}>
          <div className="m3-lightbox-card" onClick={(e) => e.stopPropagation()}>
            <div className="m3-card-head">
              <strong>{lightbox.app_name} — {lightbox.title}</strong>
              <button className="m3-btn text" onClick={() => setLightbox(null)}>Close</button>
            </div>
            <img
              src={(lightbox.big_picture_data_url || lightbox.large_icon_data_url)!}
              alt=""
              style={{ maxHeight: "65vh", objectFit: "contain", borderRadius: 14 }}
            />
            <div className="m3-chips">
              <button
                className="m3-btn"
                onClick={() =>
                  invoke("copy_notification_image", { key: lightbox.key })
                    .then(() => notify("info", "Copied notification image"))
                    .catch((e) => notify("warn", String(e)))
                }
              >
                <ImageIcon size={14} /> Copy Image
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
