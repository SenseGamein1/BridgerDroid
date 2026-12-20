import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  BatteryCharging,
  Bell,
  BellOff,
  Copy,
  Download,
  ExternalLink,
  Image as ImageIcon,
  MessageSquare,
  RefreshCw,
  Send,
  Shield,
  Smartphone,
  Star,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import type { CommsSnapshotDto, NotificationRecordDto } from "../types";

type NotifyFn = (kind: "info" | "warn" | "err", text: string) => void;
type SubTab = "active" | "history" | "calls" | "rules";

function formatPostTime(ms: number): string {
  if (!ms) return "";
  const d = new Date(ms);
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  const rel =
    diffSec < 60
      ? "just now"
      : diffSec < 3600
      ? `${Math.floor(diffSec / 60)}m ago`
      : diffSec < 86400
      ? `${Math.floor(diffSec / 3600)}h ago`
      : d.toLocaleDateString();
  return `${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · ${rel}`;
}

export function NotificationsTab({ notify }: { notify: NotifyFn }) {
  const [comms, setComms] = useState<CommsSnapshotDto | null>(null);
  const [subTab, setSubTab] = useState<SubTab>("active");
  const [filter, setFilter] = useState<"all" | "system" | "apps" | "ongoing" | "images" | "replies">("all");
  const [appFilterPkg, setAppFilterPkg] = useState("");
  const [groupByApp, setGroupByApp] = useState(false);
  const [search, setSearch] = useState("");
  const [replyMap, setReplyMap] = useState<Record<string, string>>({});
  const [lightboxNotif, setLightboxNotif] = useState<NotificationRecordDto | null>(null);
  const [exportedJson, setExportedJson] = useState("");

  const [quickSmsText, setQuickSmsText] = useState("On my way — I'll call you back soon.");
  const [smsTo, setSmsTo] = useState("");
  const [smsBody, setSmsBody] = useState("");
  const [reverseTitle, setReverseTitle] = useState("");
  const [reverseBody, setReverseBody] = useState("");
  const [blockPkg, setBlockPkg] = useState("");
  const [mutePkg, setMutePkg] = useState("");
  const [prioPkg, setPrioPkg] = useState("");
  const [noiseDraft, setNoiseDraft] = useState("");
  const [appMatrixSearch, setAppMatrixSearch] = useState("");

  const load = () => {
    invoke<CommsSnapshotDto>("get_comms_snapshot").then(setComms).catch(() => {});
  };

  useEffect(() => {
    load();
    const t = window.setInterval(load, 1400);
    return () => window.clearInterval(t);
  }, []);

  const appBuckets = useMemo(() => {
    const map = new Map<string, { pkg: string; name: string; icon: string | null; count: number }>();
    for (const n of comms?.notifications ?? []) {
      const existing = map.get(n.package_name);
      if (existing) {
        existing.count += 1;
        if (!existing.icon && (n.app_icon_data_url || n.small_icon_data_url)) {
          existing.icon = n.app_icon_data_url || n.small_icon_data_url;
        }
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
      const existing = map.get(n.package_name);
      if (existing) {
        existing.count += 1;
        if (!existing.icon && (n.app_icon_data_url || n.small_icon_data_url)) {
          existing.icon = n.app_icon_data_url || n.small_icon_data_url;
        }
      } else {
        map.set(n.package_name, {
          pkg: n.package_name,
          name: n.app_name || n.package_name,
          icon: n.app_icon_data_url || n.small_icon_data_url,
          count: 1,
        });
      }
    }
    const extraPkgs = [
      ...(comms?.prefs.blocked_packages ?? []),
      ...(comms?.prefs.muted_toast_packages ?? []),
      ...(comms?.prefs.priority_packages ?? []),
    ];
    for (const pkg of extraPkgs) {
      if (!map.has(pkg)) {
        map.set(pkg, { pkg, name: pkg, icon: null, count: 0 });
      }
    }
    const q = appMatrixSearch.trim().toLowerCase();
    return Array.from(map.values())
      .filter((a) => !q || a.name.toLowerCase().includes(q) || a.pkg.toLowerCase().includes(q))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [comms?.notifications, comms?.history, comms?.prefs, appMatrixSearch]);

  const sourceList = subTab === "history" ? comms?.history ?? [] : comms?.notifications ?? [];

  const filtered = useMemo(() => {
    return sourceList.filter((n) => {
      if (subTab === "active" && appFilterPkg && n.package_name !== appFilterPkg) return false;
      if (filter === "system" && !n.is_system) return false;
      if (filter === "apps" && n.is_system) return false;
      if (filter === "ongoing" && !n.is_ongoing) return false;
      if (filter === "images" && !n.big_picture_data_url && !n.large_icon_data_url) return false;
      if (filter === "replies" && !n.actions.some((a) => a.supports_inline_reply)) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          n.app_name.toLowerCase().includes(q) ||
          n.package_name.toLowerCase().includes(q) ||
          n.channel_name.toLowerCase().includes(q) ||
          n.title.toLowerCase().includes(q) ||
          n.text.toLowerCase().includes(q) ||
          n.message_lines.some((l) => l.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [sourceList, subTab, appFilterPkg, filter, search]);

  const grouped = useMemo(() => {
    if (!groupByApp) return null;
    const map = new Map<string, NotificationRecordDto[]>();
    for (const n of filtered) {
      const k = n.app_name || n.package_name;
      const list = map.get(k) ?? [];
      list.push(n);
      map.set(k, list);
    }
    return Array.from(map.entries());
  }, [filtered, groupByApp]);

  const updatePrefs = (patch: Partial<CommsSnapshotDto["prefs"]>) => {
    if (!comms) return;
    const next = { ...comms.prefs, ...patch };
    invoke("update_notification_prefs", { prefs: next }).then(load);
  };

  const toggleListPkg = (
    field: "blocked_packages" | "muted_toast_packages" | "priority_packages",
    pkg: string,
    label: string
  ) => {
    if (!comms || !pkg.trim()) return;
    const cleaned = pkg.trim();
    const cur = comms.prefs[field] ?? [];
    const exists = cur.includes(cleaned);
    const next = exists ? cur.filter((p) => p !== cleaned) : [...cur, cleaned];
    updatePrefs({ [field]: next });
    notify("info", exists ? `Removed ${cleaned} from ${label}.` : `Added ${cleaned} to ${label}.`);
  };

  const renderCard = (n: NotificationRecordDto, isHistory: boolean) => {
    const isPriority = comms?.prefs.priority_packages.includes(n.package_name) ?? false;
    const isMutedToast = comms?.prefs.muted_toast_packages.includes(n.package_name) ?? false;
    const mainImg = n.large_icon_data_url || n.app_icon_data_url || n.small_icon_data_url;
    const badgeImg =
      n.large_icon_data_url && (n.app_icon_data_url || n.small_icon_data_url)
        ? n.app_icon_data_url || n.small_icon_data_url
        : n.app_icon_data_url && n.small_icon_data_url
        ? n.small_icon_data_url
        : null;
    const isCircleAvatar = Boolean(n.large_icon_data_url);
    const pct =
      n.progress_max > 0 ? Math.min(100, Math.round((n.progress_current / n.progress_max) * 100)) : 0;

    return (
      <div
        className="m3-card tonal"
        key={`${isHistory ? "h" : "a"}_${n.key}`}
        style={{
          padding: "13px 15px",
          gap: 9,
          borderLeft: n.accent_color_hex
            ? `4px solid ${n.accent_color_hex}`
            : isPriority
            ? "4px solid var(--md-primary)"
            : undefined,
        }}
      >
        <div className="m3-row" style={{ alignItems: "flex-start", padding: 0, gap: 12 }}>
          <div className="m3-notif-icon">
            {mainImg ? (
              <img
                src={mainImg}
                alt={n.app_name}
                className={`m3-notif-main-img ${isCircleAvatar ? "circle" : ""}`}
              />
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
            <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
              <strong>{n.app_name}</strong>
              {isPriority && <span className="m3-assist-chip">★ Priority</span>}
              {n.is_system && <span className="m3-assist-chip">Android System</span>}
              {n.is_ongoing && <span className="m3-assist-chip">Ongoing</span>}
              {n.is_silent && <span className="m3-assist-chip">Silent</span>}
              {n.channel_name && <span className="m3-assist-chip">{n.channel_name}</span>}
              {n.category && <span className="m3-assist-chip">{n.category}</span>}
              {n.badge_count > 1 && <span className="m3-assist-chip">×{n.badge_count}</span>}
              <span className="m3-muted" style={{ fontSize: 11.5 }}>
                {formatPostTime(n.post_time_ms)}
              </span>
            </div>
            {n.title && <div style={{ fontWeight: 600, marginTop: 2 }}>{n.title}</div>}
            {(n.text || n.sub_text) && n.message_lines.length === 0 && (
              <div className="m3-muted" style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                {n.text || n.sub_text}
              </div>
            )}
            {n.message_lines.length > 0 && (
              <div className="m3-notif-threads" style={{ marginTop: 6 }}>
                {n.message_lines.map((line, i) => (
                  <div key={i} style={{ wordBreak: "break-word" }}>
                    {line}
                  </div>
                ))}
              </div>
            )}
            {n.sub_text && n.text && (
              <div className="m3-muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                {n.sub_text}
              </div>
            )}
          </div>

          <div className="m3-chips" style={{ gap: 2, flexWrap: "nowrap" }}>
            <button
              className="m3-btn text"
              title="Toggle priority app (breaks through DND & Quiet Hours)"
              onClick={() => toggleListPkg("priority_packages", n.package_name, "Priority Apps")}
            >
              <Star size={14} fill={isPriority ? "currentColor" : "none"} />
            </button>
            <button
              className="m3-btn text"
              title={isMutedToast ? "Unmute Windows Toast popups" : "Keep in Hub, silence popup toast"}
              onClick={() => toggleListPkg("muted_toast_packages", n.package_name, "Muted Toasts")}
            >
              {isMutedToast ? <Volume2 size={14} /> : <BellOff size={14} />}
            </button>
            <button
              className="m3-btn text"
              title="Copy notification text"
              onClick={() => {
                const txt = [
                  n.title,
                  n.message_lines.length > 0 ? n.message_lines.join("\n") : n.text || n.sub_text,
                ]
                  .filter(Boolean)
                  .join(" — ");
                navigator.clipboard?.writeText(txt).catch(() => {});
                notify("info", "Copied notification text.");
              }}
            >
              <Copy size={14} />
            </button>
            {!isHistory && (
              <>
                <button
                  className="m3-btn text"
                  title="Open on phone"
                  onClick={() =>
                    invoke("notification_action", {
                      key: n.key,
                      actionKey: "__open__",
                      replyText: "",
                    }).then(() => notify("info", `Opening ${n.app_name} on phone.`))
                  }
                >
                  <Smartphone size={14} />
                </button>
                <button
                  className="m3-btn text"
                  onClick={() =>
                    invoke("notification_action", {
                      key: n.key,
                      actionKey: "__dismiss__",
                      replyText: "",
                    }).then(load)
                  }
                >
                  Dismiss
                </button>
              </>
            )}
          </div>
        </div>

        {(n.progress_indeterminate || n.progress_max > 0) && (
          <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            <div className={`m3-notif-progress ${n.progress_indeterminate ? "indeterminate" : ""}`}>
              <div style={n.progress_indeterminate ? undefined : { width: `${pct}%` }} />
            </div>
            <span className="m3-muted m3-mono" style={{ fontSize: 11 }}>
              {n.progress_indeterminate ? "In progress…" : `${pct}% (${n.progress_current}/${n.progress_max})`}
            </span>
          </div>
        )}

        {n.big_picture_data_url && (
          comms?.prefs.show_big_picture_in_hub !== false ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <img
                src={n.big_picture_data_url}
                alt={n.title || n.app_name}
                className="m3-notif-bigpic"
                onClick={() => setLightboxNotif(n)}
              />
              <div className="m3-chips">
                <button
                  className="m3-btn text"
                  onClick={() =>
                    invoke("copy_notification_image", { key: n.key })
                      .then(() => notify("info", "Copied notification image to Windows clipboard."))
                      .catch((e) => notify("warn", String(e)))
                  }
                >
                  <ImageIcon size={13} /> Copy Image
                </button>
                <button
                  className="m3-btn text"
                  onClick={() =>
                    invoke("open_notification_image", { key: n.key }).catch((e) =>
                      notify("warn", String(e))
                    )
                  }
                >
                  <ExternalLink size={13} /> Open Image
                </button>
              </div>
            </div>
          ) : (
            <div className="m3-chips" style={{ flexWrap: "wrap" }}>
              <button className="m3-assist-chip" onClick={() => setLightboxNotif(n)}>
                <ImageIcon size={13} /> Preview hidden · Click to open
              </button>
              <button
                className="m3-btn text"
                onClick={() =>
                  invoke("copy_notification_image", { key: n.key })
                    .then(() => notify("info", "Copied notification image to Windows clipboard."))
                    .catch((e) => notify("warn", String(e)))
                }
              >
                Copy Image
              </button>
            </div>
          )
        )}

        {!isHistory && n.actions.length > 0 && (
          <div className="m3-chips" style={{ flexWrap: "wrap" }}>
            {n.actions.map((a) =>
              a.supports_inline_reply ? (
                <div key={a.action_key} style={{ display: "flex", gap: 6, flex: 1, minWidth: 220 }}>
                  <input
                    style={{
                      flex: 1,
                      borderRadius: 999,
                      border: "1px solid var(--md-outline)",
                      padding: "6px 12px",
                      background: "var(--md-bg)",
                      color: "var(--md-text)",
                    }}
                    placeholder={`Reply (${a.title})...`}
                    value={replyMap[n.key] ?? ""}
                    onChange={(e) => setReplyMap({ ...replyMap, [n.key]: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        const txt = (replyMap[n.key] ?? "").trim();
                        if (!txt) return;
                        invoke("notification_action", {
                          key: n.key,
                          actionKey: a.action_key,
                          replyText: txt,
                        }).then(() => {
                          setReplyMap({ ...replyMap, [n.key]: "" });
                          notify("info", `Replied to ${n.app_name}`);
                        });
                      }
                    }}
                  />
                  <button
                    className="m3-btn"
                    style={{ padding: "6px 14px" }}
                    onClick={() => {
                      const txt = (replyMap[n.key] ?? "").trim();
                      if (!txt) return;
                      invoke("notification_action", {
                        key: n.key,
                        actionKey: a.action_key,
                        replyText: txt,
                      }).then(() => {
                        setReplyMap({ ...replyMap, [n.key]: "" });
                        notify("info", `Replied to ${n.app_name}`);
                      });
                    }}
                  >
                    Send
                  </button>
                </div>
              ) : (
                <button
                  key={a.action_key}
                  className="m3-btn outlined"
                  style={{ padding: "6px 12px" }}
                  onClick={() =>
                    invoke("notification_action", {
                      key: n.key,
                      actionKey: a.action_key,
                      replyText: "",
                    }).then(() => notify("info", `Triggered '${a.title}'`))
                  }
                >
                  {a.title}
                </button>
              )
            )}
          </div>
        )}
      </div>
    );
  };

  const tel = comms?.telemetry;

  return (
    <>
      {comms?.active_call && (
        <div className="m3-otp-banner" style={{ flexWrap: "wrap", gap: 10 }}>
          <div>
            <strong>Incoming Call · {comms.active_call.status.toUpperCase()}</strong>
            <div>{comms.active_call.display_name || comms.active_call.phone_number}</div>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <input
              style={{
                borderRadius: 999,
                padding: "6px 12px",
                border: "1px solid var(--md-outline)",
                background: "var(--md-bg)",
                color: "var(--md-text)",
                minWidth: 200,
              }}
              value={quickSmsText}
              onChange={(e) => setQuickSmsText(e.target.value)}
            />
            <button
              className="m3-btn"
              onClick={() => invoke("call_command", { action: "accept", quickSms: null })}
            >
              Accept
            </button>
            <button
              className="m3-btn tonal"
              onClick={() =>
                invoke("call_command", { action: "quick_sms", quickSms: quickSmsText.trim() })
              }
            >
              Reply SMS
            </button>
            <button
              className="m3-btn danger"
              onClick={() => invoke("call_command", { action: "reject", quickSms: null })}
            >
              Decline
            </button>
          </div>
        </div>
      )}

      <div className="m3-card" style={{ padding: "14px 18px" }}>
        <div className="m3-card-head" style={{ flexWrap: "wrap" }}>
          <div className="m3-subtabs">
            <button
              className={`m3-swatch ${subTab === "active" ? "active" : ""}`}
              onClick={() => setSubTab("active")}
            >
              <Bell size={13} /> Active ({comms?.notifications.length ?? 0})
            </button>
            <button
              className={`m3-swatch ${subTab === "history" ? "active" : ""}`}
              onClick={() => setSubTab("history")}
            >
              History ({comms?.history.length ?? 0})
            </button>
            <button
              className={`m3-swatch ${subTab === "calls" ? "active" : ""}`}
              onClick={() => setSubTab("calls")}
            >
              <MessageSquare size={13} /> Calls, SMS &amp; Find Phone
            </button>
            <button
              className={`m3-swatch ${subTab === "rules" ? "active" : ""}`}
              onClick={() => setSubTab("rules")}
            >
              <Shield size={13} /> Rules &amp; Privacy
            </button>
          </div>
          <div className="m3-chips">
            <button
              className="m3-btn outlined"
              style={{ padding: "6px 12px" }}
              onClick={() =>
                invoke("sync_notifications_from_phone")
                  .then(() => notify("info", "Re-syncing all phone notifications, icons & images…"))
                  .catch((e) => notify("warn", String(e)))
              }
            >
              <RefreshCw size={13} /> Sync Now
            </button>
            {subTab === "active" && (
              <button
                className="m3-btn text"
                onClick={() =>
                  invoke("notification_dismiss_all").then(() => {
                    notify("info", "Dismissed all synced notifications.");
                    load();
                  })
                }
              >
                Dismiss All
              </button>
            )}
          </div>
        </div>
      </div>

      {(subTab === "active" || subTab === "history") && (
        <div className="m3-card">
          {subTab === "active" && appBuckets.length > 0 && (
            <div className="m3-notif-app-strip">
              <button
                className={`m3-notif-app-pill ${appFilterPkg === "" ? "active" : ""}`}
                onClick={() => setAppFilterPkg("")}
              >
                All Apps ({comms?.notifications.length ?? 0})
              </button>
              {appBuckets.map((app) => (
                <button
                  key={app.pkg}
                  className={`m3-notif-app-pill ${appFilterPkg === app.pkg ? "active" : ""}`}
                  onClick={() => setAppFilterPkg(appFilterPkg === app.pkg ? "" : app.pkg)}
                >
                  {app.icon ? <img src={app.icon} alt="" /> : <Bell size={13} />}
                  <span>
                    {app.name} ({app.count})
                  </span>
                </button>
              ))}
            </div>
          )}

          <div className="m3-card-head" style={{ flexWrap: "wrap" }}>
            <div className="m3-chips" style={{ flexWrap: "wrap" }}>
              {(["all", "system", "apps", "ongoing", "images", "replies"] as const).map((f) => (
                <button
                  key={f}
                  className={`m3-swatch ${filter === f ? "active" : ""}`}
                  onClick={() => setFilter(f)}
                >
                  {f === "images" ? "With Images" : f.charAt(0).toUpperCase() + f.slice(1)}
                </button>
              ))}
              <button
                className={`m3-swatch ${groupByApp ? "active" : ""}`}
                onClick={() => setGroupByApp(!groupByApp)}
              >
                Group by App
              </button>
            </div>
            {subTab === "history" && (
              <div className="m3-chips">
                <button
                  className="m3-btn outlined"
                  style={{ padding: "5px 12px" }}
                  onClick={async () => {
                    const json = await invoke<string>("export_notification_history_json");
                    setExportedJson(json);
                    notify("info", "Exported notification history JSON below.");
                  }}
                >
                  <Download size={13} /> Export
                </button>
                <button
                  className="m3-btn text"
                  onClick={() => invoke("clear_notification_history").then(load)}
                >
                  <Trash2 size={13} /> Clear
                </button>
              </div>
            )}
          </div>

          <div className="m3-field">
            <input
              type="text"
              placeholder="Search app, channel, package, sender, title, or text..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          {exportedJson && subTab === "history" && (
            <textarea className="m3-textarea m3-mono" rows={5} readOnly value={exportedJson} />
          )}

          {filtered.length === 0 ? (
            <div className="m3-muted">
              {subTab === "history"
                ? "Dismissed notifications appear here so you never miss an alert."
                : "No notifications match right now. Click Sync Now to refresh all active Android & System notifications with icons and images."}
            </div>
          ) : grouped ? (
            grouped.map(([appLabel, items]) => (
              <div key={appLabel} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <div className="m3-section-title">
                  {appLabel} ({items.length})
                </div>
                {items.map((n) => renderCard(n, subTab === "history"))}
              </div>
            ))
          ) : (
            filtered.map((n) => renderCard(n, subTab === "history"))
          )}
        </div>
      )}

      {subTab === "calls" && (
        <>
          {tel && (
            <div className="m3-card">
              <div className="m3-card-head">
                <h2 className="m3-title">
                  <BatteryCharging size={17} /> Phone Status, Ringer &amp; Find My Phone
                </h2>
                <span className="m3-muted m3-mono">
                  {tel.battery_pct}% {tel.is_charging ? "Charging" : "Battery"} ·{" "}
                  {tel.storage_total_bytes > 0
                    ? `${(tel.storage_free_bytes / 1e9).toFixed(1)} / ${(tel.storage_total_bytes / 1e9).toFixed(0)} GB free`
                    : "Storage --"}{" "}
                  · Wi-Fi {tel.wifi_rssi_dbm} dBm
                </span>
              </div>
              <div className="m3-chips" style={{ flexWrap: "wrap" }}>
                <button
                  className="m3-btn"
                  onClick={() =>
                    invoke("find_phone", { ringStart: true, ringerMode: null })
                      .then(() => notify("info", "Ringing phone at max alarm volume (overrides Silent)."))
                      .catch((e) => notify("warn", String(e)))
                  }
                >
                  Ring My Phone
                </button>
                <button
                  className="m3-btn outlined"
                  onClick={() => invoke("find_phone", { ringStart: false, ringerMode: null })}
                >
                  Stop Ring
                </button>
                {(["normal", "vibrate", "silent"] as const).map((mode) => (
                  <button
                    key={mode}
                    className={`m3-swatch ${tel.ringer_mode === mode ? "active" : ""}`}
                    onClick={() =>
                      invoke("find_phone", { ringStart: false, ringerMode: mode }).then(() =>
                        notify("info", `Switched phone ringer to ${mode}.`)
                      )
                    }
                  >
                    {mode.charAt(0).toUpperCase() + mode.slice(1)}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="m3-card">
            <div className="m3-card-head">
              <h2 className="m3-title">
                <MessageSquare size={17} /> SMS Hub &amp; Reverse PC→Phone Alert
              </h2>
              <button
                className="m3-btn outlined"
                onClick={() => invoke("request_sms_sync", { limit: 30 }).then(load)}
              >
                <RefreshCw size={14} /> Sync SMS
              </button>
            </div>
            <div className="m3-fields-row">
              <div className="m3-field">
                <label>Phone Number</label>
                <input value={smsTo} onChange={(e) => setSmsTo(e.target.value)} placeholder="+91..." />
              </div>
              <div className="m3-field" style={{ flex: 2 }}>
                <label>SMS Message</label>
                <input value={smsBody} onChange={(e) => setSmsBody(e.target.value)} placeholder="Type SMS..." />
              </div>
              <button
                className="m3-btn"
                style={{ alignSelf: "flex-end" }}
                onClick={() => {
                  if (!smsTo.trim() || !smsBody.trim()) return;
                  invoke("send_sms", { address: smsTo.trim(), body: smsBody.trim() })
                    .then(() => {
                      setSmsBody("");
                      notify("info", "SMS queued on phone.");
                    })
                    .catch((e) => notify("warn", String(e)));
                }}
              >
                <Send size={14} /> Send SMS
              </button>
            </div>
            {(comms?.sms_messages ?? []).slice(0, 12).map((m) => (
              <div className="m3-row" key={m.id}>
                <div>
                  <strong>{m.contact_name || m.address}</strong>{" "}
                  <span className="m3-muted">{m.is_outgoing ? "(Sent)" : "(Received)"}</span>
                  <div className="m3-muted">{m.body}</div>
                </div>
              </div>
            ))}
            <div className="m3-fields-row" style={{ marginTop: 8 }}>
              <div className="m3-field">
                <label>Push Alert Title to Phone</label>
                <input value={reverseTitle} onChange={(e) => setReverseTitle(e.target.value)} placeholder="PC Alert" />
              </div>
              <div className="m3-field" style={{ flex: 2 }}>
                <label>Alert Body</label>
                <input value={reverseBody} onChange={(e) => setReverseBody(e.target.value)} placeholder="Render finished!" />
              </div>
              <button
                className="m3-btn tonal"
                style={{ alignSelf: "flex-end" }}
                onClick={() =>
                  invoke("send_reverse_alert", { title: reverseTitle || "PC Alert", text: reverseBody })
                    .then(() => {
                      setReverseBody("");
                      notify("info", "Posted native alert on phone.");
                    })
                    .catch((e) => notify("warn", String(e)))
                }
              >
                Push Alert
              </button>
            </div>
          </div>
        </>
      )}

      {subTab === "rules" && comms && (
        <>
          <div className="m3-card">
            <h2 className="m3-title">
              <Shield size={17} /> Mirroring, Images, Quiet Hours &amp; Privacy
            </h2>
            <div className="m3-muted" style={{ fontSize: 12 }}>
              <strong>Popup Style (Short, Clean &amp; Anti-Distraction):</strong> Windows toasts replicate the short Android notification without big BridgerDroid logos.
            </div>
            <div className="m3-chips" style={{ flexWrap: "wrap" }}>
              {(
                [
                  ["compact", "Compact (Recommended)"],
                  ["full", "Full Details"],
                  ["discreet", "Discreet (App Only)"],
                  ["whisper", "Whisper (Minimal Corner Pill)"],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  className={`m3-swatch ${(comms.prefs.toast_privacy_style || "compact") === val ? "active" : ""}`}
                  onClick={() => updatePrefs({ toast_privacy_style: val })}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="m3-chips" style={{ flexWrap: "wrap" }}>
              <button
                className={`m3-swatch ${comms.prefs.toast_show_source_icon ? "active" : ""}`}
                onClick={() => updatePrefs({ toast_show_source_icon: !comms.prefs.toast_show_source_icon })}
              >
                Source App Icon: {comms.prefs.toast_show_source_icon ? "ON" : "OFF"}
              </button>
              <button
                className={`m3-swatch ${comms.prefs.toast_show_attribution ? "active" : ""}`}
                onClick={() => updatePrefs({ toast_show_attribution: !comms.prefs.toast_show_attribution })}
              >
                Extra Channel Line: {comms.prefs.toast_show_attribution ? "ON" : "OFF"}
              </button>
              <button
                className={`m3-swatch ${comms.prefs.toast_show_actions ? "active" : ""}`}
                onClick={() => updatePrefs({ toast_show_actions: !comms.prefs.toast_show_actions })}
              >
                Toast Buttons: {comms.prefs.toast_show_actions ? "ON" : "OFF"}
              </button>
              <button
                className={`m3-swatch ${comms.prefs.toast_silent ? "active" : ""}`}
                onClick={() => updatePrefs({ toast_silent: !comms.prefs.toast_silent })}
              >
                Silent Popups: {comms.prefs.toast_silent ? "ON" : "OFF"}
              </button>
            </div>
            {comms.prefs.toast_privacy_style === "whisper" && (
              <div className="m3-fields-row">
                <div className="m3-field">
                  <label>Whisper Pill Width ({comms.prefs.toast_pill_width_px}px)</label>
                  <input
                    type="range"
                    min={200}
                    max={420}
                    step={20}
                    className="m3-range"
                    value={comms.prefs.toast_pill_width_px || 280}
                    onChange={(e) => updatePrefs({ toast_pill_width_px: Number(e.target.value) })}
                  />
                </div>
                <div className="m3-field">
                  <label>Auto-Dismiss ({comms.prefs.toast_pill_timeout_sec}s)</label>
                  <input
                    type="range"
                    min={2}
                    max={12}
                    step={1}
                    className="m3-range"
                    value={comms.prefs.toast_pill_timeout_sec || 4}
                    onChange={(e) => updatePrefs({ toast_pill_timeout_sec: Number(e.target.value) })}
                  />
                </div>
              </div>
            )}

            <div className="m3-chips" style={{ flexWrap: "wrap" }}>
              <button
                className={`m3-swatch ${comms.prefs.mirror_system_notifications ? "active" : ""}`}
                onClick={() =>
                  updatePrefs({ mirror_system_notifications: !comms.prefs.mirror_system_notifications })
                }
              >
                Android System Alerts: {comms.prefs.mirror_system_notifications ? "ON" : "OFF"}
              </button>
              <button
                className={`m3-swatch ${comms.prefs.mirror_ongoing_notifications ? "active" : ""}`}
                onClick={() =>
                  updatePrefs({ mirror_ongoing_notifications: !comms.prefs.mirror_ongoing_notifications })
                }
              >
                Ongoing Alerts: {comms.prefs.mirror_ongoing_notifications ? "ON" : "OFF"}
              </button>
              <button
                className={`m3-swatch ${comms.prefs.mirror_silent_notifications ? "active" : ""}`}
                onClick={() =>
                  updatePrefs({ mirror_silent_notifications: !comms.prefs.mirror_silent_notifications })
                }
              >
                Silent / Low-Priority: {comms.prefs.mirror_silent_notifications ? "ON" : "OFF"}
              </button>
              <button
                className={`m3-swatch ${comms.prefs.win_toasts_enabled ? "active" : ""}`}
                onClick={() => updatePrefs({ win_toasts_enabled: !comms.prefs.win_toasts_enabled })}
              >
                Windows Toasts: {comms.prefs.win_toasts_enabled ? "ON" : "OFF"}
              </button>
              <button
                className={`m3-swatch ${comms.prefs.show_images_in_toasts ? "active" : ""}`}
                onClick={() => updatePrefs({ show_images_in_toasts: !comms.prefs.show_images_in_toasts })}
              >
                Images in Toasts: {comms.prefs.show_images_in_toasts ? "ON" : "OFF"}
              </button>
              <button
                className={`m3-swatch ${comms.prefs.show_big_picture_in_hub ? "active" : ""}`}
                onClick={() => updatePrefs({ show_big_picture_in_hub: !comms.prefs.show_big_picture_in_hub })}
              >
                Big Picture in Hub: {comms.prefs.show_big_picture_in_hub ? "ON" : "OFF"}
              </button>
              <button
                className={`m3-swatch ${comms.prefs.filter_input_method_notifications ? "active" : ""}`}
                onClick={() =>
                  updatePrefs({
                    filter_input_method_notifications: !comms.prefs.filter_input_method_notifications,
                  })
                }
              >
                Filter Keyboard / IME Noise: {comms.prefs.filter_input_method_notifications ? "ON" : "OFF"}
              </button>
              <button
                className={`m3-swatch ${comms.prefs.inline_reply_in_toasts ? "active" : ""}`}
                onClick={() => updatePrefs({ inline_reply_in_toasts: !comms.prefs.inline_reply_in_toasts })}
              >
                Inline Reply in Toasts: {comms.prefs.inline_reply_in_toasts ? "ON" : "OFF"}
              </button>
              <button
                className={`m3-swatch ${comms.prefs.privacy_hide_body_in_toasts ? "active" : ""}`}
                onClick={() =>
                  updatePrefs({ privacy_hide_body_in_toasts: !comms.prefs.privacy_hide_body_in_toasts })
                }
              >
                Privacy Mode (Hide Body): {comms.prefs.privacy_hide_body_in_toasts ? "ON" : "OFF"}
              </button>
              <button
                className={`m3-swatch ${comms.prefs.dnd_enabled ? "active" : ""}`}
                onClick={() => updatePrefs({ dnd_enabled: !comms.prefs.dnd_enabled })}
              >
                DND Sync: {comms.prefs.dnd_enabled ? "ON" : "OFF"}
              </button>
              <button
                className={`m3-swatch ${comms.prefs.auto_pause_media_on_call ? "active" : ""}`}
                onClick={() =>
                  updatePrefs({ auto_pause_media_on_call: !comms.prefs.auto_pause_media_on_call })
                }
              >
                Auto-Pause Media on Call: {comms.prefs.auto_pause_media_on_call ? "ON" : "OFF"}
              </button>
              <button
                className={`m3-swatch ${comms.prefs.auto_resume_media_after_call ? "active" : ""}`}
                onClick={() =>
                  updatePrefs({
                    auto_resume_media_after_call: !comms.prefs.auto_resume_media_after_call,
                  })
                }
              >
                Auto-Resume Media After Call: {comms.prefs.auto_resume_media_after_call ? "ON" : "OFF"}
              </button>
              <button
                className={`m3-swatch ${comms.prefs.battery_alerts_enabled ? "active" : ""}`}
                onClick={() => updatePrefs({ battery_alerts_enabled: !comms.prefs.battery_alerts_enabled })}
              >
                Battery Alerts: {comms.prefs.battery_alerts_enabled ? "ON" : "OFF"}
              </button>
            </div>

            <div className="m3-muted" style={{ fontSize: 12 }}>
              <strong>Keyboard / IME Noise Filter</strong> hides Samsung Keyboard / &ldquo;Select keyboard&rdquo; /
              &ldquo;Change input method&rdquo; alerts while keeping Termux and real Android System notifications enabled.
              <strong> Auto-Resume Media</strong> only resumes playback if BridgerDroid paused it for that call.
            </div>

            <div className="m3-fields-row">
              <div className="m3-field" style={{ flex: 2 }}>
                <label>Extra System Noise Keywords to Hide (case-insensitive substring)</label>
                <input
                  value={noiseDraft}
                  onChange={(e) => setNoiseDraft(e.target.value)}
                  placeholder="e.g. select keyboard, usb charging"
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && noiseDraft.trim()) {
                      const kw = noiseDraft.trim().toLowerCase();
                      const cur = comms.prefs.noise_keywords ?? [];
                      if (!cur.includes(kw)) {
                        updatePrefs({ noise_keywords: [...cur, kw] });
                      }
                      setNoiseDraft("");
                    }
                  }}
                />
              </div>
              <button
                className="m3-btn outlined"
                style={{ alignSelf: "flex-end" }}
                onClick={() => {
                  const kw = noiseDraft.trim().toLowerCase();
                  if (!kw) return;
                  const cur = comms.prefs.noise_keywords ?? [];
                  if (!cur.includes(kw)) {
                    updatePrefs({ noise_keywords: [...cur, kw] });
                    notify("info", `Added noise keyword "${kw}".`);
                  }
                  setNoiseDraft("");
                }}
              >
                Add Keyword
              </button>
            </div>
            {(comms.prefs.noise_keywords ?? []).length > 0 && (
              <div className="m3-chips" style={{ flexWrap: "wrap" }}>
                {comms.prefs.noise_keywords.map((kw) => (
                  <button
                    key={kw}
                    className="m3-assist-chip"
                    onClick={() =>
                      updatePrefs({
                        noise_keywords: comms.prefs.noise_keywords.filter((x) => x !== kw),
                      })
                    }
                    title="Click to remove keyword"
                  >
                    {kw} <X size={12} />
                  </button>
                ))}
              </div>
            )}

            <div className="m3-fields-row">
              <button
                className={`m3-swatch ${comms.prefs.quiet_hours_enabled ? "active" : ""}`}
                style={{ alignSelf: "flex-end" }}
                onClick={() => updatePrefs({ quiet_hours_enabled: !comms.prefs.quiet_hours_enabled })}
              >
                Quiet Hours: {comms.prefs.quiet_hours_enabled ? "ON" : "OFF"}
              </button>
              <div className="m3-field">
                <label>Start Hour (0–23)</label>
                <input
                  type="number"
                  min={0}
                  max={23}
                  value={comms.prefs.quiet_hours_start_hour}
                  onChange={(e) =>
                    updatePrefs({ quiet_hours_start_hour: Math.max(0, Math.min(23, Number(e.target.value))) })
                  }
                />
              </div>
              <div className="m3-field">
                <label>End Hour (0–23)</label>
                <input
                  type="number"
                  min={0}
                  max={23}
                  value={comms.prefs.quiet_hours_end_hour}
                  onChange={(e) =>
                    updatePrefs({ quiet_hours_end_hour: Math.max(0, Math.min(23, Number(e.target.value))) })
                  }
                />
              </div>
            </div>
          </div>

          <div className="m3-card">
            <div className="m3-card-head" style={{ flexWrap: "wrap" }}>
              <h2 className="m3-title">1-Tap Per-App Notification Toggles</h2>
              <span className="m3-muted">{knownApps.length} apps</span>
            </div>
            <div className="m3-field">
              <input
                value={appMatrixSearch}
                onChange={(e) => setAppMatrixSearch(e.target.value)}
                placeholder="Filter seen apps (e.g. WhatsApp, Termux, System UI)..."
              />
            </div>
            {knownApps.length === 0 ? (
              <div className="m3-muted">
                Apps appear here automatically as notifications arrive, or add any package manually below.
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 340, overflowY: "auto" }}>
                {knownApps.map((app) => {
                  const isBlocked = comms.prefs.blocked_packages.includes(app.pkg);
                  const isMuted = comms.prefs.muted_toast_packages.includes(app.pkg);
                  const isPriority = comms.prefs.priority_packages.includes(app.pkg);
                  return (
                    <div key={app.pkg} className="m3-app-toggle-row">
                      {app.icon ? (
                        <img src={app.icon} alt="" />
                      ) : (
                        <span
                          style={{
                            width: 26,
                            height: 26,
                            borderRadius: 8,
                            display: "grid",
                            placeItems: "center",
                            background: "var(--md-surface-highest)",
                          }}
                        >
                          <Bell size={13} />
                        </span>
                      )}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {app.name}
                        </div>
                        <div className="m3-muted m3-mono" style={{ fontSize: 10.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {app.pkg}
                        </div>
                      </div>
                      <div className="m3-chips" style={{ gap: 5, flexWrap: "nowrap" }}>
                        <button
                          className={`m3-swatch ${!isBlocked ? "active" : ""}`}
                          style={{ padding: "4px 10px", fontSize: 11.5 }}
                          onClick={() => toggleListPkg("blocked_packages", app.pkg, "Blocked Apps")}
                        >
                          {isBlocked ? "Blocked" : "Allow"}
                        </button>
                        <button
                          className={`m3-swatch ${!isMuted && !isBlocked ? "active" : ""}`}
                          style={{ padding: "4px 10px", fontSize: 11.5 }}
                          disabled={isBlocked}
                          onClick={() => toggleListPkg("muted_toast_packages", app.pkg, "Muted Toasts")}
                        >
                          {isMuted ? "Muted" : "Toast"}
                        </button>
                        <button
                          className={`m3-swatch ${isPriority ? "active" : ""}`}
                          style={{ padding: "4px 10px", fontSize: 11.5 }}
                          onClick={() => toggleListPkg("priority_packages", app.pkg, "Priority Apps")}
                        >
                          ★ Priority
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="m3-card">
            <h2 className="m3-title">Add Package Manually (Blocked · Muted Toasts · Priority)</h2>
            <div className="m3-fields-row">
              <div className="m3-field" style={{ flex: 1 }}>
                <label>Block Completely (hidden from Hub &amp; Toasts)</label>
                <input value={blockPkg} onChange={(e) => setBlockPkg(e.target.value)} placeholder="com.noisy.app" />
              </div>
              <button
                className="m3-btn outlined"
                style={{ alignSelf: "flex-end" }}
                onClick={() => {
                  toggleListPkg("blocked_packages", blockPkg, "Blocked Apps");
                  setBlockPkg("");
                }}
              >
                Block
              </button>
            </div>
            <div className="m3-fields-row">
              <div className="m3-field" style={{ flex: 1 }}>
                <label>Mute Popup Toasts Only (still visible in Hub)</label>
                <input value={mutePkg} onChange={(e) => setMutePkg(e.target.value)} placeholder="com.chat.app" />
              </div>
              <button
                className="m3-btn outlined"
                style={{ alignSelf: "flex-end" }}
                onClick={() => {
                  toggleListPkg("muted_toast_packages", mutePkg, "Muted Toasts");
                  setMutePkg("");
                }}
              >
                Mute Toast
              </button>
            </div>
            <div className="m3-fields-row">
              <div className="m3-field" style={{ flex: 1 }}>
                <label>Priority Apps (always alert, breaks through DND &amp; Quiet Hours)</label>
                <input value={prioPkg} onChange={(e) => setPrioPkg(e.target.value)} placeholder="com.whatsapp" />
              </div>
              <button
                className="m3-btn tonal"
                style={{ alignSelf: "flex-end" }}
                onClick={() => {
                  toggleListPkg("priority_packages", prioPkg, "Priority Apps");
                  setPrioPkg("");
                }}
              >
                Add Priority
              </button>
            </div>

            {comms.prefs.blocked_packages.length > 0 && (
              <div className="m3-chips" style={{ flexWrap: "wrap" }}>
                <span className="m3-muted">Blocked:</span>
                {comms.prefs.blocked_packages.map((pkg) => (
                  <button
                    key={pkg}
                    className="m3-assist-chip"
                    onClick={() => toggleListPkg("blocked_packages", pkg, "Blocked Apps")}
                  >
                    {pkg} <X size={12} />
                  </button>
                ))}
              </div>
            )}
            {comms.prefs.muted_toast_packages.length > 0 && (
              <div className="m3-chips" style={{ flexWrap: "wrap" }}>
                <span className="m3-muted">Muted Toasts:</span>
                {comms.prefs.muted_toast_packages.map((pkg) => (
                  <button
                    key={pkg}
                    className="m3-assist-chip"
                    onClick={() => toggleListPkg("muted_toast_packages", pkg, "Muted Toasts")}
                  >
                    {pkg} <X size={12} />
                  </button>
                ))}
              </div>
            )}
            {comms.prefs.priority_packages.length > 0 && (
              <div className="m3-chips" style={{ flexWrap: "wrap" }}>
                <span className="m3-muted">Priority:</span>
                {comms.prefs.priority_packages.map((pkg) => (
                  <button
                    key={pkg}
                    className="m3-assist-chip"
                    onClick={() => toggleListPkg("priority_packages", pkg, "Priority Apps")}
                  >
                    ★ {pkg} <X size={12} />
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {lightboxNotif?.big_picture_data_url && (
        <div className="m3-lightbox" onClick={() => setLightboxNotif(null)}>
          <div className="m3-lightbox-card" onClick={(e) => e.stopPropagation()}>
            <div className="m3-card-head">
              <strong>
                {lightboxNotif.app_name} — {lightboxNotif.title}
              </strong>
              <button className="m3-btn text" onClick={() => setLightboxNotif(null)}>
                Close
              </button>
            </div>
            <img
              src={lightboxNotif.big_picture_data_url}
              alt={lightboxNotif.title}
              style={{ maxHeight: "65vh", objectFit: "contain", borderRadius: 16 }}
            />
            <div className="m3-chips">
              <button
                className="m3-btn"
                onClick={() =>
                  invoke("copy_notification_image", { key: lightboxNotif.key })
                    .then(() => notify("info", "Image copied to Windows clipboard."))
                    .catch((e) => notify("warn", String(e)))
                }
              >
                <Copy size={14} /> Copy Image
              </button>
              <button
                className="m3-btn outlined"
                onClick={() =>
                  invoke("open_notification_image", { key: lightboxNotif.key }).catch((e) =>
                    notify("warn", String(e))
                  )
                }
              >
                <ExternalLink size={14} /> Open in Photos
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
