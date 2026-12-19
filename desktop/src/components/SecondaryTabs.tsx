import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  BatteryCharging,
  Bell,
  Camera,
  Copy,
  ExternalLink,
  FolderOpen,
  Heart,
  Image as ImageIcon,
  Link2,
  MessageSquare,
  MonitorSmartphone,
  Pause,
  Play,
  Plus,
  Power,
  RefreshCw,
  Send,
  Share2,
  SkipBack,
  SkipForward,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type {
  CommsSnapshotDto,
  DockConfig,
  DockTile,
  GalleryItemDto,
  GallerySnapshotDto,
  NotificationRecordDto,
  PeripheralsSnapshotDto,
  ShareDropStatus,
  StorageBrowseDto,
  TransferItemDto,
} from "../types";

type NotifyFn = (kind: "info" | "warn" | "err", text: string) => void;

const TILE_COLORS = ["#4F5DE8", "#0284C7", "#0D9488", "#16A34A", "#D97706", "#DC2626", "#7C3AED", "#334155"];

export function NotificationsTab({ notify }: { notify: NotifyFn }) {
  const [comms, setComms] = useState<CommsSnapshotDto | null>(null);
  const [filter, setFilter] = useState<"all" | "system" | "apps" | "ongoing">("all");
  const [groupByApp, setGroupByApp] = useState(false);
  const [search, setSearch] = useState("");
  const [replyMap, setReplyMap] = useState<Record<string, string>>({});
  const [quickSmsText, setQuickSmsText] = useState("On my way — I'll call you back soon.");
  const [smsTo, setSmsTo] = useState("");
  const [smsBody, setSmsBody] = useState("");
  const [reverseTitle, setReverseTitle] = useState("");
  const [reverseBody, setReverseBody] = useState("");
  const [blockPkg, setBlockPkg] = useState("");

  const load = () => {
    invoke<CommsSnapshotDto>("get_comms_snapshot").then(setComms).catch(() => {});
  };

  useEffect(() => {
    load();
    const t = window.setInterval(load, 1500);
    return () => window.clearInterval(t);
  }, []);

  const filtered = useMemo(() => {
    const items = comms?.notifications ?? [];
    return items.filter((n) => {
      if (filter === "system" && !n.is_system) return false;
      if (filter === "apps" && n.is_system) return false;
      if (filter === "ongoing" && !n.is_ongoing) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          n.app_name.toLowerCase().includes(q) ||
          n.package_name.toLowerCase().includes(q) ||
          n.title.toLowerCase().includes(q) ||
          n.text.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [comms, filter, search]);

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

  const blockPackage = (pkg: string) => {
    if (!comms || !pkg.trim()) return;
    updatePrefs({
      blocked_packages: [...new Set([...comms.prefs.blocked_packages, pkg.trim()])],
    });
    notify("info", `Blocked notifications from ${pkg.trim()}`);
  };

  const unblockPackage = (pkg: string) => {
    if (!comms) return;
    updatePrefs({
      blocked_packages: comms.prefs.blocked_packages.filter((p) => p !== pkg),
    });
  };

  const tel = comms?.telemetry;

  const renderNotifCard = (n: NotificationRecordDto) => (
    <div className="m3-card tonal" key={n.key} style={{ padding: "12px 14px", gap: 8 }}>
      <div className="m3-row" style={{ alignItems: "flex-start", padding: 0 }}>
        <div className="m3-notif-icon">
          {n.app_icon_data_url ? <img src={n.app_icon_data_url} alt={n.app_name} /> : <Bell size={16} />}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <strong>{n.app_name}</strong>
            {n.is_system && <span className="m3-assist-chip">Android System</span>}
            {n.is_ongoing && <span className="m3-assist-chip">Ongoing</span>}
            <span className="m3-muted m3-mono" style={{ fontSize: 10.5 }}>
              {n.package_name}
            </span>
          </div>
          {n.title && <div style={{ fontWeight: 600, marginTop: 2 }}>{n.title}</div>}
          <div className="m3-muted" style={{ whiteSpace: "pre-wrap" }}>
            {n.text || n.sub_text}
          </div>
        </div>
        <div className="m3-chips" style={{ gap: 4 }}>
          <button
            className="m3-btn text"
            title="Copy notification text"
            onClick={() => {
              const txt = [n.title, n.text || n.sub_text].filter(Boolean).join(" — ");
              navigator.clipboard?.writeText(txt).catch(() => {});
              notify("info", "Copied notification text.");
            }}
          >
            <Copy size={14} />
          </button>
          <button
            className="m3-btn text"
            title="Mute / block this app"
            onClick={() => blockPackage(n.package_name)}
          >
            Mute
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
        </div>
      </div>
      {n.actions.length > 0 && (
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
            <Bell size={17} /> Notification Mirroring Settings
          </h2>
          <button
            className="m3-btn text"
            onClick={() => {
              invoke("notification_dismiss_all").then(() => {
                notify("info", "Cleared & dismissed all synced notifications.");
                load();
              });
            }}
          >
            Dismiss All
          </button>
        </div>
        {comms && (
          <div className="m3-chips" style={{ flexWrap: "wrap" }}>
            <button
              className={`m3-swatch ${comms.prefs.mirror_system_notifications ? "active" : ""}`}
              onClick={() =>
                updatePrefs({ mirror_system_notifications: !comms.prefs.mirror_system_notifications })
              }
            >
              Android System Notifications: {comms.prefs.mirror_system_notifications ? "ON" : "OFF"}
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
              className={`m3-swatch ${comms.prefs.win_toasts_enabled ? "active" : ""}`}
              onClick={() => updatePrefs({ win_toasts_enabled: !comms.prefs.win_toasts_enabled })}
            >
              Windows Toasts: {comms.prefs.win_toasts_enabled ? "ON" : "OFF"}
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
              className={`m3-swatch ${comms.prefs.battery_alerts_enabled ? "active" : ""}`}
              onClick={() =>
                updatePrefs({ battery_alerts_enabled: !comms.prefs.battery_alerts_enabled })
              }
            >
              Battery Alerts: {comms.prefs.battery_alerts_enabled ? "ON" : "OFF"}
            </button>
          </div>
        )}
        {comms && comms.prefs.blocked_packages.length > 0 && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            <span className="m3-muted" style={{ fontSize: 12 }}>
              Blocked apps:
            </span>
            {comms.prefs.blocked_packages.map((pkg) => (
              <button
                key={pkg}
                className="m3-assist-chip"
                title="Click to unblock"
                onClick={() => unblockPackage(pkg)}
              >
                {pkg} <X size={12} />
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="m3-card">
        <div className="m3-card-head">
          <h2 className="m3-title">All Notifications ({filtered.length})</h2>
          <div className="m3-chips" style={{ flexWrap: "wrap" }}>
            {(["all", "system", "apps", "ongoing"] as const).map((f) => (
              <button
                key={f}
                className={`m3-swatch ${filter === f ? "active" : ""}`}
                onClick={() => setFilter(f)}
              >
                {f.charAt(0).toUpperCase() + f.slice(1)}
              </button>
            ))}
            <button
              className={`m3-swatch ${groupByApp ? "active" : ""}`}
              onClick={() => setGroupByApp(!groupByApp)}
            >
              Group by App
            </button>
          </div>
        </div>
        <div className="m3-field">
          <input
            type="text"
            placeholder="Search app, package, title, or text..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {filtered.length === 0 ? (
          <div className="m3-muted">
            No notifications match right now. Ensure &quot;ALL Notifications &amp; OTP Listener&quot;
            is granted in the Android app&apos;s More → Health tab (or click Health &amp; Logs →
            Boost via USB).
          </div>
        ) : grouped ? (
          grouped.map(([appLabel, items]) => (
            <div key={appLabel} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div className="m3-section-title">
                {appLabel} ({items.length})
              </div>
              {items.map(renderNotifCard)}
            </div>
          ))
        ) : (
          filtered.map(renderNotifCard)
        )}
      </div>

      <div className="m3-card">
        <div className="m3-card-head">
          <h2 className="m3-title">
            <MessageSquare size={17} /> SMS Hub &amp; Reverse Alert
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
        {(comms?.sms_messages ?? []).slice(0, 10).map((m) => (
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
            <label>Send Alert Title to Phone</label>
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
                  notify("info", "Sent alert to phone.");
                })
                .catch((e) => notify("warn", String(e)))
            }
          >
            Push Alert
          </button>
        </div>
        <div className="m3-fields-row">
          <div className="m3-field">
            <label>Block Specific Package</label>
            <input
              value={blockPkg}
              onChange={(e) => setBlockPkg(e.target.value)}
              placeholder="e.g. com.noisy.app"
            />
          </div>
          <button
            className="m3-btn outlined"
            style={{ alignSelf: "flex-end" }}
            onClick={() => {
              blockPackage(blockPkg);
              setBlockPkg("");
            }}
          >
            Block App
          </button>
        </div>
      </div>
    </>
  );
}

export function GalleryTab({ notify }: { notify: NotifyFn }) {
  const [snap, setSnap] = useState<GallerySnapshotDto | null>(null);
  const [activeBucket, setActiveBucket] = useState("");
  const [limit, setLimit] = useState(60);
  const [selected, setSelected] = useState<GalleryItemDto | null>(null);
  const requestedThumbsRef = useRef<Set<string>>(new Set());

  const loadSnap = () => {
    invoke<GallerySnapshotDto>("get_gallery_snapshot").then(setSnap).catch(() => {});
  };

  const refreshList = (bucket = activeBucket, reqLimit = limit) => {
    invoke("gallery_list", {
      bucketId: bucket,
      offset: 0,
      limit: reqLimit,
      includeAlbums: true,
    }).catch((e) => notify("warn", String(e)));
  };

  useEffect(() => {
    loadSnap();
    refreshList("", 60);
    const t = window.setInterval(loadSnap, 1500);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    const missing = (snap?.items ?? [])
      .filter((i) => !i.thumb_data_url && !requestedThumbsRef.current.has(i.media_id))
      .slice(0, 18)
      .map((i) => i.media_id);
    if (missing.length > 0) {
      missing.forEach((id) => requestedThumbsRef.current.add(id));
      invoke("gallery_thumbs", { mediaIds: missing, sizePx: 300 }).catch(() => {});
    }
  }, [snap?.items]);

  const stagedForSelected = selected ? snap?.staged_files[selected.media_id] : undefined;

  return (
    <>
      {snap?.latest_screenshot && (
        <div className="m3-otp-banner">
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            {snap.latest_screenshot.preview_data_url && (
              <img
                src={snap.latest_screenshot.preview_data_url}
                alt="New screenshot"
                style={{ width: 64, height: 64, borderRadius: 12, objectFit: "cover" }}
              />
            )}
            <div>
              <strong>Instant Phone Screenshot</strong>
              <div className="m3-mono">{snap.latest_screenshot.item.filename}</div>
            </div>
          </div>
          <div className="m3-chips">
            <button
              className="m3-btn"
              onClick={() =>
                invoke("gallery_copy_or_drag", {
                  mediaId: snap.latest_screenshot!.item.media_id,
                })
                  .then((p) => notify("info", `Ready to paste into any app (CF_HDROP): ${p}`))
                  .catch((e) => notify("warn", String(e)))
              }
            >
              Fetch &amp; Copy File
            </button>
            <button
              className="m3-btn text"
              onClick={() => invoke("gallery_dismiss_screenshot").then(loadSnap)}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div className="m3-card">
        <div className="m3-card-head">
          <h2 className="m3-title">
            <ImageIcon size={17} /> Native Phone Gallery ({snap?.total_count ?? 0})
          </h2>
          <div className="m3-chips">
            <span className="m3-muted">
              Cache: {((snap?.cache_size_bytes ?? 0) / (1024 * 1024)).toFixed(1)} MB
            </span>
            <button
              className="m3-btn outlined"
              onClick={() => {
                requestedThumbsRef.current.clear();
                refreshList(activeBucket, limit);
              }}
            >
              <RefreshCw size={14} /> Refresh
            </button>
            <button
              className="m3-btn text"
              onClick={() => {
                requestedThumbsRef.current.clear();
                invoke("gallery_clear_cache").then(loadSnap);
              }}
            >
              Clear Cache
            </button>
          </div>
        </div>

        <div className="m3-chips" style={{ flexWrap: "wrap" }}>
          <button
            className={`m3-swatch ${activeBucket === "" ? "active" : ""}`}
            onClick={() => {
              setActiveBucket("");
              setLimit(60);
              requestedThumbsRef.current.clear();
              refreshList("", 60);
            }}
          >
            All Photos &amp; Videos
          </button>
          {(snap?.albums ?? []).slice(0, 14).map((a) => (
            <button
              key={a.bucket_id}
              className={`m3-swatch ${activeBucket === a.bucket_id ? "active" : ""}`}
              onClick={() => {
                setActiveBucket(a.bucket_id);
                setLimit(60);
                requestedThumbsRef.current.clear();
                refreshList(a.bucket_id, 60);
              }}
            >
              {a.name} ({a.item_count})
            </button>
          ))}
        </div>

        {(snap?.items ?? []).length === 0 ? (
          <div className="m3-muted">
            No gallery items loaded yet. Grant &quot;Photos &amp; Videos&quot; permission on your
            phone (More → Health), then click Refresh.
          </div>
        ) : (
          <>
            <div className="m3-gallery-grid">
              {(snap?.items ?? []).map((item) => (
                <button
                  key={item.media_id}
                  className="m3-gallery-tile"
                  onClick={() => setSelected(item)}
                >
                  {item.thumb_data_url ? (
                    <img src={item.thumb_data_url} alt={item.filename} loading="lazy" />
                  ) : (
                    <div style={{ display: "grid", placeItems: "center", height: "100%" }}>
                      <ImageIcon size={24} />
                    </div>
                  )}
                  <div className="m3-gallery-badge">
                    {item.kind === "video" ? "▶ " : ""}
                    {item.filename}
                  </div>
                </button>
              ))}
            </div>
            {(snap?.items.length ?? 0) < (snap?.total_count ?? 0) && (
              <button
                className="m3-btn outlined"
                style={{ alignSelf: "center" }}
                onClick={() => {
                  const nextLimit = limit + 60;
                  setLimit(nextLimit);
                  refreshList(activeBucket, nextLimit);
                }}
              >
                Load More ({snap?.items.length} / {snap?.total_count})
              </button>
            )}
          </>
        )}
      </div>

      {selected && (
        <div className="m3-lightbox" onClick={() => setSelected(null)}>
          <div className="m3-lightbox-card" onClick={(e) => e.stopPropagation()}>
            <div className="m3-card-head">
              <strong>{selected.filename}</strong>
              <button className="m3-btn text" onClick={() => setSelected(null)}>
                Close
              </button>
            </div>
            {selected.thumb_data_url && (
              <img
                src={selected.thumb_data_url}
                alt={selected.filename}
                style={{ maxHeight: "55vh", objectFit: "contain", borderRadius: 16 }}
              />
            )}
            <div className="m3-muted">
              {selected.bucket_name} · {selected.width}×{selected.height} ·{" "}
              {(selected.size_bytes / 1024).toFixed(1)} KB
            </div>
            <div className="m3-chips" style={{ flexWrap: "wrap" }}>
              <button
                className="m3-btn"
                onClick={() =>
                  invoke("gallery_copy_or_drag", { mediaId: selected.media_id })
                    .then((p) => {
                      notify("info", `Staged & copied CF_HDROP to clipboard: ${p}`);
                      loadSnap();
                    })
                    .catch((e) => notify("warn", String(e)))
                }
              >
                Fetch Full &amp; Copy File
              </button>
              {stagedForSelected && (
                <button
                  className="m3-btn outlined"
                  onClick={() =>
                    invoke("open_local_path", { path: stagedForSelected }).catch((e) =>
                      notify("warn", String(e))
                    )
                  }
                >
                  <ExternalLink size={14} /> Open File
                </button>
              )}
              <button
                className="m3-btn tonal"
                onClick={() =>
                  invoke("gallery_action", { mediaId: selected.media_id, action: "favorite" })
                    .then(() => notify("info", "Favorite toggle requested on phone."))
                    .catch((e) => notify("warn", String(e)))
                }
              >
                <Heart size={14} /> Favorite
              </button>
              <button
                className="m3-btn danger"
                onClick={() =>
                  invoke("gallery_action", { mediaId: selected.media_id, action: "delete" })
                    .then(() => {
                      notify("info", "Delete request sent to phone.");
                      setSelected(null);
                    })
                    .catch((e) => notify("warn", String(e)))
                }
              >
                <Trash2 size={14} /> Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function ShareDropFilesTab({
  notify,
  defaultDlDir,
}: {
  notify: NotifyFn;
  defaultDlDir: string;
}) {
  const [sd, setSd] = useState<ShareDropStatus | null>(null);
  const [transfers, setTransfers] = useState<TransferItemDto[]>([]);
  const [storage, setStorage] = useState<StorageBrowseDto | null>(null);
  const [sendPath, setSendPath] = useState("");
  const [shareWebPath, setShareWebPath] = useState("");
  const [dlDir, setDlDir] = useState(defaultDlDir);
  const [snip, setSnip] = useState("");

  const load = () => {
    invoke<ShareDropStatus>("get_sharedrop_status").then(setSd).catch(() => {});
    invoke<TransferItemDto[]>("get_transfers").then(setTransfers).catch(() => {});
    invoke<StorageBrowseDto>("get_storage_browse").then(setStorage).catch(() => {});
  };

  useEffect(() => {
    load();
    const t = window.setInterval(load, 1500);
    return () => window.clearInterval(t);
  }, []);

  return (
    <>
      <div className="m3-card hero">
        <div className="m3-card-head">
          <h2 className="m3-title">
            <Share2 size={18} /> Universal Web ShareDrop (iPhone / iPad / Mac / Linux)
          </h2>
          {sd?.running ? (
            <button className="m3-btn outlined" onClick={() => invoke("stop_sharedrop").then(load)}>
              Stop Portal
            </button>
          ) : (
            <button
              className="m3-btn"
              onClick={() =>
                invoke<ShareDropStatus>("start_sharedrop", { port: 53318 })
                  .then((s) => {
                    setSd(s);
                    notify("info", `ShareDrop live at ${s.url}`);
                  })
                  .catch((e) => notify("err", String(e)))
              }
            >
              Start ShareDrop Portal
            </button>
          )}
        </div>
        <div className="m3-muted">
          Two-way zero-install AirDrop-style local web bridge (streaming large video uploads with
          no 2 MB cap). Scan from Safari or Chrome on any device on your LAN.
        </div>
        {sd?.running && sd.qr_svg && (
          <div className="m3-qr-layout">
            <div className="m3-qr-frame" dangerouslySetInnerHTML={{ __html: sd.qr_svg }} />
            <div style={{ flex: 1, minWidth: 220, display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <span className="m3-mono">{sd.url}</span>
                <button
                  className="m3-btn text"
                  onClick={() => {
                    if (sd.url) {
                      navigator.clipboard?.writeText(sd.url).catch(() => {});
                      notify("info", "Copied ShareDrop link.");
                    }
                  }}
                >
                  <Copy size={13} /> Copy URL
                </button>
              </div>
              <div className="m3-muted">Files received from browsers: {sd.received_count}</div>
              <div className="m3-fields-row">
                <input
                  style={{
                    flex: 1,
                    borderRadius: 12,
                    padding: "8px 12px",
                    border: "1px solid var(--md-outline)",
                    background: "var(--md-bg)",
                    color: "var(--md-text)",
                  }}
                  placeholder="Share text/link to connected browsers..."
                  value={snip}
                  onChange={(e) => setSnip(e.target.value)}
                />
                <button
                  className="m3-btn tonal"
                  onClick={() => {
                    if (!snip.trim()) return;
                    invoke("sharedrop_add_snippet", { text: snip.trim() }).then(() => {
                      setSnip("");
                      load();
                    });
                  }}
                >
                  Post
                </button>
              </div>
              <div className="m3-fields-row">
                <input
                  style={{
                    flex: 1,
                    borderRadius: 12,
                    padding: "8px 12px",
                    border: "1px solid var(--md-outline)",
                    background: "var(--md-bg)",
                    color: "var(--md-text)",
                  }}
                  placeholder="PC file path to offer for browser download..."
                  value={shareWebPath}
                  onChange={(e) => setShareWebPath(e.target.value)}
                />
                <button
                  className="m3-btn outlined"
                  onClick={() =>
                    invoke("sharedrop_share_file", { localPath: shareWebPath })
                      .then(() => {
                        setShareWebPath("");
                        notify("info", "File is now downloadable from ShareDrop browsers.");
                        load();
                      })
                      .catch((e) => notify("warn", String(e)))
                  }
                >
                  Share File
                </button>
              </div>
              {(sd.shared_files ?? []).length > 0 && (
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {sd.shared_files.map((f) => (
                    <button
                      key={f.id}
                      className="m3-assist-chip"
                      onClick={() => invoke("sharedrop_remove_file", { id: f.id }).then(load)}
                    >
                      {f.filename} ({(f.size_bytes / 1024).toFixed(0)} KB) <X size={12} />
                    </button>
                  ))}
                </div>
              )}
              {(sd.shared_texts ?? []).slice(0, 4).map((s) => (
                <div key={s.id} className="m3-row" style={{ padding: "4px 0" }}>
                  <span className="m3-muted" style={{ flex: 1, wordBreak: "break-word" }}>
                    <strong>{s.from}:</strong> {s.text}
                  </span>
                  <button
                    className="m3-btn text"
                    onClick={() => {
                      navigator.clipboard?.writeText(s.text).catch(() => {});
                      notify("info", "Snippet copied.");
                    }}
                  >
                    Copy
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="m3-card">
        <div className="m3-card-head">
          <h2 className="m3-title">
            <Upload size={17} /> Send File to Phone &amp; Transfers
          </h2>
          <button
            className="m3-btn outlined"
            onClick={() =>
              invoke("open_local_path", { path: dlDir }).catch((e) => notify("warn", String(e)))
            }
          >
            <FolderOpen size={14} /> Open Downloads
          </button>
        </div>
        <div className="m3-fields-row">
          <div className="m3-field" style={{ flex: 2 }}>
            <label>Local File Path on PC</label>
            <input
              value={sendPath}
              onChange={(e) => setSendPath(e.target.value)}
              placeholder="C:\Users\...\file.pdf"
            />
          </div>
          <button
            className="m3-btn"
            style={{ alignSelf: "flex-end" }}
            onClick={() =>
              invoke("send_file_to_phone", { localPath: sendPath.trim() })
                .then(() => {
                  setSendPath("");
                  notify("info", "File offer sent to phone.");
                  load();
                })
                .catch((e) => notify("warn", String(e)))
            }
          >
            Send File
          </button>
        </div>
        <div className="m3-fields-row">
          <div className="m3-field" style={{ flex: 2 }}>
            <label>Download Folder</label>
            <input value={dlDir} onChange={(e) => setDlDir(e.target.value)} />
          </div>
          <button
            className="m3-btn outlined"
            style={{ alignSelf: "flex-end" }}
            onClick={() =>
              invoke("set_download_dir", { path: dlDir.trim() })
                .then(() => notify("info", "Updated download folder."))
                .catch((e) => notify("err", String(e)))
            }
          >
            Save Folder
          </button>
        </div>
        {transfers.map((tr) => (
          <div className="m3-row" key={tr.transfer_id}>
            <div>
              <strong>{tr.filename}</strong>{" "}
              <span className="m3-muted">
                ({tr.direction} · {tr.state})
              </span>
              <div className="m3-muted m3-mono">
                {(tr.transferred_bytes / 1024).toFixed(0)} / {(tr.total_bytes / 1024).toFixed(0)} KB
                {tr.speed_kbps > 0 ? ` · ${(tr.speed_kbps / 1024).toFixed(1)} MB/s` : ""}
              </div>
            </div>
            {tr.state === "active" || tr.state === "paused" ? (
              <button
                className="m3-btn outlined"
                onClick={() =>
                  invoke("toggle_transfer_pause", { transferId: tr.transfer_id }).then(load)
                }
              >
                {tr.state === "paused" ? "Resume" : "Pause"}
              </button>
            ) : null}
          </div>
        ))}
      </div>

      <div className="m3-card">
        <div className="m3-card-head">
          <h2 className="m3-title">
            <FolderOpen size={17} /> Quick Phone Storage Browser
          </h2>
          <button
            className="m3-btn outlined"
            onClick={() => invoke("browse_phone_storage", { path: "" }).then(load)}
          >
            Browse Root
          </button>
        </div>
        {storage?.path && <div className="m3-mono m3-muted">{storage.path}</div>}
        {storage?.error && <div className="m3-muted">{storage.error}</div>}
        {(storage?.entries ?? []).slice(0, 40).map((e) => (
          <div className="m3-row" key={e.path}>
            <span>
              {e.is_dir ? "📁 " : "📄 "}
              {e.name}
            </span>
            {e.is_dir ? (
              <button
                className="m3-btn text"
                onClick={() => invoke("browse_phone_storage", { path: e.path }).then(load)}
              >
                Open
              </button>
            ) : (
              <span className="m3-muted m3-mono">{(e.size_bytes / 1024).toFixed(0)} KB</span>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

export function DockAudioTab({ notify }: { notify: NotifyFn }) {
  const [snap, setSnap] = useState<PeripheralsSnapshotDto | null>(null);
  const [selectedPageIdx, setSelectedPageIdx] = useState(0);
  const [newTileLabel, setNewTileLabel] = useState("");
  const [newTileKind, setNewTileKind] = useState("hotkey");
  const [newTilePayload, setNewTilePayload] = useState("Ctrl+Shift+Esc");
  const [newTileColor, setNewTileColor] = useState(TILE_COLORS[0]);
  const [newPageName, setNewPageName] = useState("");
  const [newPageProc, setNewPageProc] = useState("");
  const [newCmdLabel, setNewCmdLabel] = useState("");
  const [newCmdLine, setNewCmdLine] = useState("");

  const load = () => {
    invoke<PeripheralsSnapshotDto>("get_peripherals_snapshot").then(setSnap).catch(() => {});
  };

  useEffect(() => {
    load();
    const t = window.setInterval(load, 2000);
    return () => window.clearInterval(t);
  }, []);

  const saveDock = (next: DockConfig, msg: string) => {
    invoke("save_dock_config", { config: next })
      .then(() => {
        notify("info", msg);
        load();
      })
      .catch((e) => notify("warn", String(e)));
  };

  const page = snap?.dock.pages[selectedPageIdx] ?? snap?.dock.pages[0];

  return (
    <>
      <div className="m3-stat-grid">
        <div className="m3-stat-card">
          <span className="m3-muted">PC CPU</span>
          <strong style={{ fontSize: 22 }}>{snap ? `${snap.pc_cpu_pct.toFixed(0)}%` : "--"}</strong>
        </div>
        <div className="m3-stat-card">
          <span className="m3-muted">PC RAM</span>
          <strong style={{ fontSize: 22 }}>{snap ? `${snap.pc_ram_pct.toFixed(0)}%` : "--"}</strong>
        </div>
        <div className="m3-stat-card">
          <span className="m3-muted">Foreground App</span>
          <strong style={{ fontSize: 15 }}>{snap?.active_foreground_process || "Idle"}</strong>
        </div>
      </div>

      <div className="m3-card">
        <div className="m3-card-head">
          <h2 className="m3-title">
            <Volume2 size={17} /> Windows Core Audio Mixer &amp; Output Switcher
          </h2>
          <div className="m3-chips">
            <button className="m3-btn outlined" onClick={() => invoke("control_pc_media", { action: "prev" })}>
              <SkipBack size={14} />
            </button>
            <button className="m3-btn" onClick={() => invoke("control_pc_media", { action: "play_pause" })}>
              <Play size={14} /> / <Pause size={14} />
            </button>
            <button className="m3-btn outlined" onClick={() => invoke("control_pc_media", { action: "next" })}>
              <SkipForward size={14} />
            </button>
          </div>
        </div>
        {snap && (
          <>
            {snap.mixer.outputs.length > 0 && (
              <div className="m3-chips" style={{ flexWrap: "wrap" }}>
                <span className="m3-muted" style={{ fontSize: 12 }}>
                  Output:
                </span>
                {snap.mixer.outputs.map((o) => (
                  <button
                    key={o.endpoint_id}
                    className={`m3-swatch ${o.is_default ? "active" : ""}`}
                    onClick={() =>
                      invoke("set_audio_volume", {
                        targetId: o.endpoint_id,
                        volume: null,
                        muted: null,
                        setDefaultOutput: true,
                      })
                        .then(() => {
                          notify("info", `Switched audio output to ${o.name}`);
                          load();
                        })
                        .catch((e) => notify("warn", String(e)))
                    }
                  >
                    {o.name}
                  </button>
                ))}
              </div>
            )}
            <div className="m3-row">
              <strong style={{ minWidth: 140 }}>Master Volume</strong>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                className="m3-range"
                value={snap.mixer.master_volume}
                onChange={(e) =>
                  invoke("set_audio_volume", {
                    targetId: "__master__",
                    volume: Number(e.target.value),
                    muted: null,
                    setDefaultOutput: false,
                  }).then(load)
                }
              />
              <button
                className="m3-btn text"
                onClick={() =>
                  invoke("set_audio_volume", {
                    targetId: "__master__",
                    volume: null,
                    muted: !snap.mixer.master_muted,
                    setDefaultOutput: false,
                  }).then(load)
                }
              >
                {snap.mixer.master_muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
              </button>
            </div>
            {snap.mixer.sessions.map((s) => (
              <div className="m3-row" key={s.session_id}>
                <span style={{ minWidth: 140 }}>{s.app_name}</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  className="m3-range"
                  value={s.volume}
                  onChange={(e) =>
                    invoke("set_audio_volume", {
                      targetId: s.session_id,
                      volume: Number(e.target.value),
                      muted: null,
                      setDefaultOutput: false,
                    }).then(load)
                  }
                />
                <button
                  className="m3-btn text"
                  onClick={() =>
                    invoke("set_audio_volume", {
                      targetId: s.session_id,
                      volume: null,
                      muted: !s.muted,
                      setDefaultOutput: false,
                    }).then(load)
                  }
                >
                  {s.muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
                </button>
              </div>
            ))}
          </>
        )}
      </div>

      <div className="m3-card">
        <div className="m3-card-head">
          <h2 className="m3-title">Custom PC Dock Builder (Synced to Phone)</h2>
          <div className="m3-chips" style={{ flexWrap: "wrap" }}>
            {snap && (
              <button
                className={`m3-swatch ${snap.dock.context_auto_switch ? "active" : ""}`}
                onClick={() =>
                  saveDock(
                    { ...snap.dock, context_auto_switch: !snap.dock.context_auto_switch },
                    "Updated context-aware Dock switching."
                  )
                }
              >
                Auto-Switch by App: {snap.dock.context_auto_switch ? "ON" : "OFF"}
              </button>
            )}
            <button
              className="m3-btn tonal"
              onClick={() =>
                invoke("push_dock_to_phone")
                  .then(() => notify("info", "Synced Dock layout to phone!"))
                  .catch((e) => notify("warn", String(e)))
              }
            >
              Push to Phone
            </button>
          </div>
        </div>
        <div className="m3-chips" style={{ flexWrap: "wrap" }}>
          {(snap?.dock.pages ?? []).map((p, i) => (
            <button
              key={p.id}
              className={`m3-swatch ${selectedPageIdx === i ? "active" : ""}`}
              onClick={() => setSelectedPageIdx(i)}
            >
              {p.name}
              {p.match_process ? ` (${p.match_process})` : ""}
            </button>
          ))}
        </div>
        <div className="m3-dock-grid">
          {(page?.tiles ?? []).map((t) => (
            <div
              key={t.id}
              className="m3-dock-tile"
              style={{ borderLeft: `4px solid ${t.color}`, position: "relative" }}
            >
              <button
                className="m3-btn text"
                style={{ position: "absolute", top: 4, right: 4, padding: 4 }}
                title="Delete tile"
                onClick={() => {
                  if (!snap || !page) return;
                  const pages = snap.dock.pages.map((p) =>
                    p.id === page.id ? { ...p, tiles: p.tiles.filter((x) => x.id !== t.id) } : p
                  );
                  saveDock({ ...snap.dock, pages }, `Removed tile '${t.label}'.`);
                }}
              >
                <Trash2 size={13} />
              </button>
              <button
                style={{
                  background: "transparent",
                  border: 0,
                  padding: 0,
                  textAlign: "left",
                  color: "inherit",
                  cursor: "pointer",
                  display: "flex",
                  flexDirection: "column",
                  gap: 3,
                }}
                onClick={() => {
                  if (t.action_kind === "power")
                    invoke("execute_power_action", { action: t.payload, commandId: null });
                  else if (t.action_kind === "media")
                    invoke("control_pc_media", { action: t.payload });
                  else if (t.action_kind === "command")
                    invoke("execute_power_action", { action: "command", commandId: t.payload });
                  else notify("info", `Tile '${t.label}' runs ${t.action_kind}: '${t.payload}'`);
                }}
              >
                <strong>{t.label}</strong>
                <span className="m3-muted m3-mono">
                  {t.action_kind}: {t.payload}
                </span>
              </button>
            </div>
          ))}
        </div>

        <div className="m3-fields-row" style={{ marginTop: 8 }}>
          <div className="m3-field">
            <label>New Tile Label</label>
            <input
              value={newTileLabel}
              onChange={(e) => setNewTileLabel(e.target.value)}
              placeholder="e.g. Mute Discord"
            />
          </div>
          <div className="m3-field">
            <label>Action Type</label>
            <select
              className="m3-select"
              value={newTileKind}
              onChange={(e) => setNewTileKind(e.target.value)}
            >
              <option value="hotkey">Hotkey (e.g. Ctrl+Shift+M)</option>
              <option value="media">Media (play_pause/next/prev)</option>
              <option value="power">Power (lock/monitor_off/sleep)</option>
              <option value="url">Open URL</option>
              <option value="snippet">Type Text Snippet</option>
              <option value="command">Whitelisted Command ID</option>
            </select>
          </div>
          <div className="m3-field" style={{ flex: 1.5 }}>
            <label>Payload</label>
            <input
              value={newTilePayload}
              onChange={(e) => setNewTilePayload(e.target.value)}
              placeholder="Ctrl+Shift+M"
            />
          </div>
          <button
            className="m3-btn"
            style={{ alignSelf: "flex-end" }}
            onClick={() => {
              if (!snap || !page || !newTileLabel.trim() || !newTilePayload.trim()) return;
              const tile: DockTile = {
                id: `tile_${Date.now()}`,
                label: newTileLabel.trim(),
                icon: "zap",
                color: newTileColor,
                action_kind: newTileKind,
                payload: newTilePayload.trim(),
                confirm: false,
              };
              const pages = snap.dock.pages.map((p) =>
                p.id === page.id ? { ...p, tiles: [...p.tiles, tile] } : p
              );
              saveDock({ ...snap.dock, pages }, `Added '${tile.label}' and pushed to phone!`);
              setNewTileLabel("");
            }}
          >
            <Plus size={14} /> Add Tile
          </button>
        </div>
        <div className="m3-chips" style={{ flexWrap: "wrap" }}>
          <span className="m3-muted" style={{ fontSize: 12 }}>
            Tile Color:
          </span>
          {TILE_COLORS.map((hex) => (
            <button
              key={hex}
              className={`m3-swatch ${newTileColor === hex ? "active" : ""}`}
              onClick={() => setNewTileColor(hex)}
              style={{ padding: "4px 10px" }}
            >
              <span className="m3-swatch-dot" style={{ backgroundColor: hex }} />
            </button>
          ))}
        </div>

        <div className="m3-fields-row" style={{ marginTop: 6 }}>
          <div className="m3-field">
            <label>New Deck Page Name</label>
            <input
              value={newPageName}
              onChange={(e) => setNewPageName(e.target.value)}
              placeholder="e.g. Video Editing"
            />
          </div>
          <div className="m3-field">
            <label>Auto-Switch Process (optional)</label>
            <input
              value={newPageProc}
              onChange={(e) => setNewPageProc(e.target.value)}
              placeholder="e.g. Resolve"
            />
          </div>
          <button
            className="m3-btn outlined"
            style={{ alignSelf: "flex-end" }}
            onClick={() => {
              if (!snap || !newPageName.trim()) return;
              const nextPages = [
                ...snap.dock.pages,
                {
                  id: `page_${Date.now()}`,
                  name: newPageName.trim(),
                  match_process: newPageProc.trim() || null,
                  cols: 3,
                  tiles: [],
                },
              ];
              saveDock({ ...snap.dock, pages: nextPages }, `Added deck '${newPageName.trim()}'.`);
              setSelectedPageIdx(nextPages.length - 1);
              setNewPageName("");
              setNewPageProc("");
            }}
          >
            Add Page
          </button>
        </div>
      </div>

      <div className="m3-card">
        <h2 className="m3-title">
          <Power size={17} /> Remote Power &amp; Whitelisted Commands
        </h2>
        <div className="m3-chips" style={{ flexWrap: "wrap" }}>
          {(["lock", "monitor_off", "sleep", "wake"] as const).map((a) => (
            <button
              key={a}
              className="m3-btn outlined"
              onClick={() =>
                invoke("execute_power_action", { action: a, commandId: null })
                  .then(() => notify("info", `Executed ${a}`))
                  .catch((e) => notify("warn", String(e)))
              }
            >
              {a.replace("_", " ").toUpperCase()}
            </button>
          ))}
        </div>
        {(snap?.dock.whitelisted_commands ?? []).map((cmd) => (
          <div className="m3-row" key={cmd.id}>
            <div>
              <strong>{cmd.label}</strong>
              <div className="m3-muted m3-mono">
                id: {cmd.id} · {cmd.command}
              </div>
            </div>
            <div className="m3-chips">
              <button
                className="m3-btn tonal"
                onClick={() =>
                  invoke("execute_power_action", { action: "command", commandId: cmd.id })
                    .then(() => notify("info", `Ran '${cmd.label}'`))
                    .catch((e) => notify("warn", String(e)))
                }
              >
                Run
              </button>
              <button
                className="m3-btn text"
                onClick={() => {
                  if (!snap) return;
                  saveDock(
                    {
                      ...snap.dock,
                      whitelisted_commands: snap.dock.whitelisted_commands.filter((c) => c.id !== cmd.id),
                    },
                    `Removed command '${cmd.label}'.`
                  );
                }}
              >
                <Trash2 size={14} />
              </button>
            </div>
          </div>
        ))}
        <div className="m3-fields-row">
          <div className="m3-field">
            <label>New Command Label</label>
            <input
              value={newCmdLabel}
              onChange={(e) => setNewCmdLabel(e.target.value)}
              placeholder="e.g. Open VS Code"
            />
          </div>
          <div className="m3-field" style={{ flex: 2 }}>
            <label>PowerShell / Command</label>
            <input
              value={newCmdLine}
              onChange={(e) => setNewCmdLine(e.target.value)}
              placeholder="code.cmd"
            />
          </div>
          <button
            className="m3-btn outlined"
            style={{ alignSelf: "flex-end" }}
            onClick={() => {
              if (!snap || !newCmdLabel.trim() || !newCmdLine.trim()) return;
              const id = newCmdLabel
                .trim()
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, "_");
              saveDock(
                {
                  ...snap.dock,
                  whitelisted_commands: [
                    ...snap.dock.whitelisted_commands,
                    { id, label: newCmdLabel.trim(), command: newCmdLine.trim(), confirm: false },
                  ],
                },
                `Whitelisted '${newCmdLabel.trim()}'.`
              );
              setNewCmdLabel("");
              setNewCmdLine("");
            }}
          >
            Add Command
          </button>
        </div>
      </div>
    </>
  );
}

export function MirrorInputsTab({ notify }: { notify: NotifyFn }) {
  const [preset, setPreset] = useState<"light" | "balanced" | "crisp">("light");
  const [screenOff, setScreenOff] = useState(true);
  const [forwardAudio, setForwardAudio] = useState(true);
  const [lens, setLens] = useState<"front" | "rear" | "ultrawide">("front");
  const [torch, setTorch] = useState(false);
  const [handoffUrl, setHandoffUrl] = useState("https://");

  const dims =
    preset === "light"
      ? { dim: 540, fps: 30, br: 2_000_000 }
      : preset === "balanced"
      ? { dim: 720, fps: 60, br: 4_000_000 }
      : { dim: 1080, fps: 60, br: 8_000_000 };

  return (
    <>
      <div className="m3-card">
        <h2 className="m3-title">
          <Link2 size={17} /> Instant Tab / Link Handoff (PC → Phone)
        </h2>
        <div className="m3-fields-row">
          <div className="m3-field" style={{ flex: 2 }}>
            <label>URL to open immediately on your phone</label>
            <input
              value={handoffUrl}
              onChange={(e) => setHandoffUrl(e.target.value)}
              placeholder="https://example.com"
            />
          </div>
          <button
            className="m3-btn"
            style={{ alignSelf: "flex-end" }}
            onClick={() =>
              invoke("send_url_to_phone", { url: handoffUrl })
                .then(() => notify("info", "Sent URL to phone!"))
                .catch((e) => notify("warn", String(e)))
            }
          >
            <Send size={14} /> Open on Phone
          </button>
        </div>
      </div>

      <div className="m3-card">
        <div className="m3-card-head">
          <h2 className="m3-title">
            <MonitorSmartphone size={17} /> Screen Mirroring Control (Protocol Ready)
          </h2>
          <span className="m3-assist-chip">Roadmap · Control Signaling Live</span>
        </div>
        <div className="m3-muted">
          Protocol signaling &amp; quality presets are live; hardware{" "}
          <code>MediaProjection</code> H.264 capture on Android and WebCodecs{" "}
          <code>VideoDecoder</code> rendering on Windows are scheduled for the next milestone
          release (v1.1). Presets tune target bitrate, resolution cap, and FPS.
        </div>
        <div className="m3-chips" style={{ flexWrap: "wrap" }}>
          {(["light", "balanced", "crisp"] as const).map((p) => (
            <button
              key={p}
              className={`m3-swatch ${preset === p ? "active" : ""}`}
              onClick={() => setPreset(p)}
            >
              {p === "light"
                ? "Ultra-Light (540p/30fps/2M)"
                : p === "balanced"
                ? "Balanced (720p/60fps/4M)"
                : "Crisp (1080p/60fps/8M)"}
            </button>
          ))}
        </div>
        <div className="m3-chips">
          <button
            className={`m3-swatch ${screenOff ? "active" : ""}`}
            onClick={() => setScreenOff(!screenOff)}
          >
            Screen-Off Mode: {screenOff ? "ON" : "OFF"}
          </button>
          <button
            className={`m3-swatch ${forwardAudio ? "active" : ""}`}
            onClick={() => setForwardAudio(!forwardAudio)}
          >
            Audio Forwarding: {forwardAudio ? "ON" : "OFF"}
          </button>
        </div>
        <div className="m3-chips">
          <button
            className="m3-btn"
            onClick={() =>
              invoke("control_screen_mirror", {
                start: true,
                maxDimension: dims.dim,
                maxFps: dims.fps,
                bitrateBps: dims.br,
                screenOff,
                forwardAudio,
              })
                .then(() => notify("info", "Sent screen mirroring control frame to phone."))
                .catch((e) => notify("warn", String(e)))
            }
          >
            Send Start Signal
          </button>
          <button
            className="m3-btn outlined"
            onClick={() =>
              invoke("control_screen_mirror", {
                start: false,
                maxDimension: dims.dim,
                maxFps: dims.fps,
                bitrateBps: dims.br,
                screenOff: false,
                forwardAudio: false,
              })
            }
          >
            Send Stop Signal
          </button>
        </div>
      </div>

      <div className="m3-card">
        <div className="m3-card-head">
          <h2 className="m3-title">
            <Camera size={17} /> Virtual Camera &amp; Mic Control (Protocol Ready)
          </h2>
          <span className="m3-assist-chip">Roadmap · windows-vcam Pending</span>
        </div>
        <div className="m3-muted">
          The Windows 11 <code>MFCreateVirtualCamera</code> COM DLL lives in{" "}
          <code>windows-vcam/</code> (placeholder). On Android 14+ you can also use built-in USB
          Webcam mode over cable right alongside BirdgerDroid.
        </div>
        <div className="m3-chips" style={{ flexWrap: "wrap" }}>
          {(["front", "rear", "ultrawide"] as const).map((l) => (
            <button
              key={l}
              className={`m3-swatch ${lens === l ? "active" : ""}`}
              onClick={() => setLens(l)}
            >
              Lens: {l}
            </button>
          ))}
          <button
            className={`m3-swatch ${torch ? "active" : ""}`}
            onClick={() => setTorch(!torch)}
          >
            Torch: {torch ? "ON" : "OFF"}
          </button>
        </div>
        <div className="m3-chips">
          <button
            className="m3-btn"
            onClick={() =>
              invoke("control_virtual_camera", {
                start: true,
                lens,
                width: 1280,
                height: 720,
                fps: 30,
                torch,
                rotationDeg: 0,
                mirrorHorizontal: lens === "front",
              })
                .then(() => notify("info", "Camera control signal sent to phone."))
                .catch((e) => notify("warn", String(e)))
            }
          >
            Send Start Signal
          </button>
          <button
            className="m3-btn outlined"
            onClick={() =>
              invoke("control_virtual_camera", {
                start: false,
                lens,
                width: 1280,
                height: 720,
                fps: 30,
                torch: false,
                rotationDeg: 0,
                mirrorHorizontal: false,
              })
            }
          >
            Send Stop Signal
          </button>
        </div>
      </div>
    </>
  );
}
