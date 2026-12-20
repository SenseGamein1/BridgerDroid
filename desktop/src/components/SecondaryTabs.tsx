import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Camera,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  Headphones,
  Heart,
  Image as ImageIcon,
  Keyboard,
  Link2,
  Mic,
  MicOff,
  MonitorSmartphone,
  MousePointerClick,
  Pause,
  Play,
  Plus,
  Power,
  RefreshCw,
  Send,
  Share2,
  SkipBack,
  SkipForward,
  Terminal,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type {
  DockConfig,
  DockTile,
  GalleryItemDto,
  GallerySnapshotDto,
  PeripheralsSnapshotDto,
  ShareDropStatus,
  StorageBrowseDto,
  TransferItemDto,
} from "../types";

type NotifyFn = (kind: "info" | "warn" | "err", text: string) => void;
type NotifyUndoFn = (text: string, undo: () => void) => void;

const TILE_COLORS = ["#4F5DE8", "#0284C7", "#0D9488", "#16A34A", "#D97706", "#DC2626", "#7C3AED", "#334155"];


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
                      notify("info", `Uncompressed original copied (CF_HDROP): ${p}`);
                      loadSnap();
                    })
                    .catch((e) => notify("warn", String(e)))
                }
              >
                Copy Original (Lossless)
              </button>
              <button
                className="m3-btn tonal"
                onClick={() =>
                  invoke<string>("save_gallery_original", { mediaId: selected.media_id })
                    .then((p) => notify("info", `Saved 100% uncompressed original -> ${p}`))
                    .catch((e) => notify("warn", String(e)))
                }
              >
                <Download size={14} /> Save Original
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

  useEffect(() => {
    if (defaultDlDir && !dlDir) setDlDir(defaultDlDir);
  }, [defaultDlDir, dlDir]);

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
            className="m3-btn tonal"
            style={{ alignSelf: "flex-end" }}
            onClick={() =>
              invoke<string | null>("pick_download_folder")
                .then((picked) => {
                  if (!picked) return;
                  setDlDir(picked);
                  return invoke("set_download_dir", { path: picked }).then(() =>
                    notify("info", `Download folder set to ${picked}`)
                  );
                })
                .catch((e) => notify("err", String(e)))
            }
          >
            <FolderOpen size={14} /> Browse Folder…
          </button>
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

export function DockAudioTab({
  notify,
  notifyUndo,
}: {
  notify: NotifyFn;
  notifyUndo?: NotifyUndoFn;
}) {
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
  const [micSampleRate, setMicSampleRate] = useState<16000 | 48000>(48000);
  const [micGain, setMicGain] = useState(1.2);
  const [micMuted, setMicMuted] = useState(false);
  const [relayRate, setRelayRate] = useState<16000 | 48000>(48000);
  const [termuxScript, setTermuxScript] = useState("/data/data/com.termux/files/home/script.sh");
  const [termuxArgs, setTermuxArgs] = useState("");

  const load = () => {
    invoke<PeripheralsSnapshotDto>("get_peripherals_snapshot").then(setSnap).catch(() => {});
  };

  useEffect(() => {
    load();
    const t = window.setInterval(load, snap?.mic.active ? 350 : 2000);
    return () => window.clearInterval(t);
  }, [snap?.mic.active]);

  const sendMicControl = (start: boolean, rate = micSampleRate, gain = micGain, mute = micMuted) => {
    invoke("control_phone_mic", { start, sampleRate: rate, gain, mute })
      .then(() => {
        notify("info", start ? `Phone Mic streaming at ${rate / 1000} kHz (zero camera).` : "Stopped Phone Mic.");
        load();
      })
      .catch((e) => notify("warn", String(e)));
  };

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
        <div className="m3-card-head" style={{ flexWrap: "wrap" }}>
          <h2 className="m3-title">
            {micMuted ? <MicOff size={17} /> : <Mic size={17} />} Dedicated Phone Mic-Only Stream
          </h2>
          <div className="m3-chips" style={{ flexWrap: "wrap" }}>
            {snap?.mic.virtual_cable_name && (
              <span className="m3-assist-chip connected" title="Detected virtual audio cable">
                Cable: {snap.mic.virtual_cable_name}
              </span>
            )}
            <span className={`m3-assist-chip ${snap?.mic.active ? "connected" : ""}`}>
              {snap?.mic.active
                ? `Live · ${(snap.mic.sample_rate_hz / 1000).toFixed(0)} kHz · ${snap.mic.packets_received} pkts`
                : "Idle (Zero Camera)"}
            </span>
          </div>
        </div>
        <div className="m3-muted">
          Streams pure mono PCM16 microphone audio from your phone without opening the camera.
          Enable Monitor/Playback to hear it live or route it to a Virtual Audio Cable (VB-Cable / VoiceMeeter) as a PC mic.
        </div>
        <div className="m3-vu-track">
          <div className="m3-vu-fill" style={{ width: `${snap?.mic.active ? snap.mic.vu_level_pct : 0}%` }} />
        </div>
        <div className="m3-chips" style={{ flexWrap: "wrap" }}>
          <button
            className={`m3-btn ${snap?.mic.active ? "danger" : ""}`}
            onClick={() => sendMicControl(!snap?.mic.active)}
          >
            {snap?.mic.active ? <MicOff size={14} /> : <Mic size={14} />}
            {snap?.mic.active ? "Stop Mic" : "Start Mic-Only"}
          </button>
          <button
            className={`m3-swatch ${micMuted ? "active" : ""}`}
            onClick={() => {
              const next = !micMuted;
              setMicMuted(next);
              if (snap?.mic.active) sendMicControl(true, micSampleRate, micGain, next);
            }}
          >
            {micMuted ? "Muted" : "Mute Mic"}
          </button>
          <button
            className={`m3-swatch ${snap?.mic.monitor_enabled ? "active" : ""}`}
            onClick={() =>
              invoke("set_mic_monitor", { enabled: !snap?.mic.monitor_enabled }).then(() => {
                notify(
                  "info",
                  !snap?.mic.monitor_enabled
                    ? "Playing Phone Mic on default PC audio output."
                    : "Stopped local Phone Mic playback."
                );
                load();
              })
            }
          >
            Monitor on PC Output: {snap?.mic.monitor_enabled ? "ON" : "OFF"}
          </button>
          {([16000, 48000] as const).map((sr) => (
            <button
              key={sr}
              className={`m3-swatch ${micSampleRate === sr ? "active" : ""}`}
              onClick={() => {
                setMicSampleRate(sr);
                if (snap?.mic.active) sendMicControl(true, sr, micGain, micMuted);
              }}
            >
              {sr / 1000} kHz
            </button>
          ))}
        </div>
        <div className="m3-row" style={{ padding: 0, flexWrap: "wrap" }}>
          <label className="m3-checkbox-row">
            <input
              type="checkbox"
              checked={snap?.mic.noise_suppress ?? true}
              onChange={(e) =>
                invoke("set_mic_noise_suppress", { enabled: e.target.checked }).then(() => {
                  notify(
                    "info",
                    e.target.checked ? "RNNoise AI noise suppression ON." : "RNNoise noise suppression OFF."
                  );
                  load();
                })
              }
            />
            RNNoise AI Noise Suppression
          </label>
          <button
            className="m3-btn outlined"
            style={{ padding: "6px 12px" }}
            onClick={() =>
              invoke("open_external_url", { url: "https://vb-audio.com/Cable/" }).catch(() => {})
            }
          >
            {snap?.mic.virtual_cable_name ? `Virtual Cable Ready` : "Setup Virtual Mic (VB-Cable)"}
          </button>
        </div>
        <div className="m3-row" style={{ padding: 0 }}>
          <span className="m3-muted" style={{ minWidth: 110 }}>
            Mic Gain: <strong>{micGain.toFixed(1)}×</strong>
          </span>
          <input
            type="range"
            min={0.4}
            max={3.5}
            step={0.1}
            className="m3-range"
            value={micGain}
            onChange={(e) => {
              const g = Number(e.target.value);
              setMicGain(g);
              if (snap?.mic.active) {
                invoke("control_phone_mic", {
                  start: true,
                  sampleRate: micSampleRate,
                  gain: g,
                  mute: micMuted,
                }).catch(() => {});
              }
            }}
          />
        </div>
      </div>

      <div className="m3-card">
        <div className="m3-card-head" style={{ flexWrap: "wrap" }}>
          <h2 className="m3-title">
            <Headphones size={17} /> PC Audio → Phone Headphone Bridge (AudioRelay)
          </h2>
          <span className={`m3-assist-chip ${snap?.audio_relay.active ? "connected" : ""}`}>
            {snap?.audio_relay.active
              ? `Streaming · ${(snap.audio_relay.sample_rate_hz / 1000).toFixed(0)} kHz · ${snap.audio_relay.packets_sent} pkts`
              : "Idle"}
          </span>
        </div>
        <div className="m3-muted">
          Captures PC system audio via Windows WASAPI Loopback and streams it to your phone headphones over USB or LAN.
        </div>
        <div className="m3-chips" style={{ flexWrap: "wrap" }}>
          <button
            className={`m3-btn ${snap?.audio_relay.active ? "danger" : ""}`}
            onClick={() =>
              invoke("set_audio_relay", { start: !snap?.audio_relay.active, sampleRate: relayRate })
                .then(() => {
                  notify("info", snap?.audio_relay.active ? "Stopped PC Audio relay." : "Streaming PC audio to phone headphones!");
                  load();
                })
                .catch((e) => notify("warn", String(e)))
            }
          >
            <Headphones size={14} /> {snap?.audio_relay.active ? "Stop Audio Relay" : "Stream PC Audio to Phone"}
          </button>
          {([16000, 48000] as const).map((sr) => (
            <button
              key={sr}
              className={`m3-swatch ${relayRate === sr ? "active" : ""}`}
              onClick={() => setRelayRate(sr)}
            >
              {sr / 1000} kHz
            </button>
          ))}
        </div>
      </div>

      <div className="m3-card">
        <div className="m3-card-head">
          <h2 className="m3-title">Custom PC Dock Builder (Synced to Phone)</h2>
          <div className="m3-chips" style={{ flexWrap: "wrap" }}>
            <button
              className="m3-btn outlined"
              style={{ padding: "6px 12px" }}
              onClick={() =>
                invoke<string>("export_deck_file", { pageId: page?.id ?? null })
                  .then((p) => notify("info", `Exported deck -> ${p}`))
                  .catch((e) => {
                    if (!String(e).includes("cancelled")) notify("warn", String(e));
                  })
              }
            >
              <Download size={13} /> Export .bdeck
            </button>
            <button
              className="m3-btn outlined"
              style={{ padding: "6px 12px" }}
              onClick={() =>
                invoke("import_deck_file")
                  .then(() => {
                    notify("info", "Imported community .bdeck deck & synced to phone!");
                    load();
                  })
                  .catch((e) => {
                    if (!String(e).includes("cancelled")) notify("warn", String(e));
                  })
              }
            >
              <Upload size={13} /> Import .bdeck
            </button>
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
        <div className="m3-chips" style={{ flexWrap: "wrap", alignItems: "center" }}>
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
          {snap && page && snap.dock.pages.length > 1 && (
            <button
              className="m3-btn text"
              title="Delete current deck page"
              onClick={() => {
                const prevDock = snap.dock;
                const nextPages = snap.dock.pages.filter((p) => p.id !== page.id);
                invoke("save_dock_config", { config: { ...snap.dock, pages: nextPages } })
                  .then(() => {
                    setSelectedPageIdx(0);
                    load();
                    if (notifyUndo) {
                      notifyUndo(`Deleted page '${page.name}'`, () =>
                        saveDock(prevDock, `Restored page '${page.name}'.`)
                      );
                    } else {
                      notify("info", `Deleted page '${page.name}'.`);
                    }
                  })
                  .catch((e) => notify("warn", String(e)));
              }}
            >
              <Trash2 size={13} /> Delete Page
            </button>
          )}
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
                  const prevDock = snap.dock;
                  const pages = snap.dock.pages.map((p) =>
                    p.id === page.id ? { ...p, tiles: p.tiles.filter((x) => x.id !== t.id) } : p
                  );
                  invoke("save_dock_config", { config: { ...snap.dock, pages } })
                    .then(() => {
                      load();
                      if (notifyUndo) {
                        notifyUndo(`Removed tile '${t.label}'`, () =>
                          saveDock(prevDock, `Restored tile '${t.label}'.`)
                        );
                      } else {
                        notify("info", `Removed tile '${t.label}'.`);
                      }
                    })
                    .catch((e) => notify("warn", String(e)));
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
              <option value="termux">Termux Script Path</option>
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
          <Terminal size={17} /> Two-Way Termux Power-User Hook
        </h2>
        <div className="m3-fields-row">
          <div className="m3-field" style={{ flex: 2 }}>
            <label>Android Termux Script Path</label>
            <input value={termuxScript} onChange={(e) => setTermuxScript(e.target.value)} />
          </div>
          <div className="m3-field">
            <label>Arguments (optional)</label>
            <input value={termuxArgs} onChange={(e) => setTermuxArgs(e.target.value)} placeholder="--verbose" />
          </div>
          <button
            className="m3-btn tonal"
            style={{ alignSelf: "flex-end" }}
            onClick={() =>
              invoke("trigger_termux_command", {
                scriptPath: termuxScript.trim(),
                arguments: termuxArgs.trim(),
                label: "Termux Hook",
                background: true,
              })
                .then(() => notify("info", "Sent Termux RUN_COMMAND trigger to phone!"))
                .catch((e) => notify("warn", String(e)))
            }
          >
            Run on Phone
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
                  const prevDock = snap.dock;
                  invoke("save_dock_config", {
                    config: {
                      ...snap.dock,
                      whitelisted_commands: snap.dock.whitelisted_commands.filter((c) => c.id !== cmd.id),
                    },
                  })
                    .then(() => {
                      load();
                      if (notifyUndo) {
                        notifyUndo(`Removed command '${cmd.label}'`, () =>
                          saveDock(prevDock, `Restored command '${cmd.label}'.`)
                        );
                      } else {
                        notify("info", `Removed command '${cmd.label}'.`);
                      }
                    })
                    .catch((e) => notify("warn", String(e)));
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
  const [mcText, setMcText] = useState("");
  const [mcActive, setMcActive] = useState(false);
  const [vcamMsg, setVcamMsg] = useState("");
  const [vcamReady, setVcamReady] = useState(false);

  useEffect(() => {
    invoke<{ status_msg: string; dll_registered: boolean }>("get_vcam_status")
      .then((s) => {
        setVcamMsg(s.status_msg);
        setVcamReady(s.dll_registered);
      })
      .catch(() => {});
  }, []);

  const dims =
    preset === "light"
      ? { dim: 540, fps: 30, br: 2_000_000 }
      : preset === "balanced"
      ? { dim: 720, fps: 60, br: 4_000_000 }
      : { dim: 1080, fps: 60, br: 8_000_000 };

  return (
    <>
      <div className="m3-card">
        <div className="m3-card-head" style={{ flexWrap: "wrap" }}>
          <h2 className="m3-title">
            <MousePointerClick size={17} /> PC Keyboard &amp; Mouse → Phone (Multi Control)
          </h2>
          <span className={`m3-assist-chip ${mcActive ? "connected" : ""}`}>
            {mcActive ? "ACTIVE · Ctrl+Alt+P to exit" : "Hotkey: Ctrl+Alt+P"}
          </span>
        </div>
        <div className="m3-muted">
          Control your Android phone sitting on its Desk Stand directly from your PC (no Galaxy Book required).
          Toggle with <strong>Ctrl+Alt+P</strong> or send live typing/navigation over ADB below.
        </div>
        <div className="m3-chips" style={{ flexWrap: "wrap" }}>
          <button
            className="m3-btn"
            onClick={() =>
              invoke<boolean>("toggle_multi_control", { enabled: !mcActive })
                .then((st) => {
                  setMcActive(st);
                  notify("info", st ? "Multi Control armed (Ctrl+Alt+P)." : "Multi Control off.");
                })
                .catch((e) => notify("warn", String(e)))
            }
          >
            {mcActive ? "Turn Off Multi Control" : "Toggle Multi Control"}
          </button>
          <button className="m3-btn outlined" onClick={() => invoke("multi_control_adb_input", { kind: "key", keycode: 4 })}>
            Back
          </button>
          <button className="m3-btn outlined" onClick={() => invoke("multi_control_adb_input", { kind: "key", keycode: 3 })}>
            Home
          </button>
          <button className="m3-btn outlined" onClick={() => invoke("multi_control_adb_input", { kind: "key", keycode: 187 })}>
            Recents
          </button>
          <button className="m3-btn outlined" onClick={() => invoke("multi_control_adb_input", { kind: "key", keycode: 26 })}>
            Power
          </button>
        </div>
        <div className="m3-fields-row">
          <div className="m3-field" style={{ flex: 2 }}>
            <label>Type straight into focused phone field (via ADB)</label>
            <input
              value={mcText}
              onChange={(e) => setMcText(e.target.value)}
              placeholder="Type text & press Enter..."
              onKeyDown={(e) => {
                if (e.key === "Enter" && mcText.trim()) {
                  invoke("multi_control_adb_input", { kind: "text", text: mcText })
                    .then(() => {
                      setMcText("");
                      notify("info", "Typed text on phone.");
                    })
                    .catch((err) => notify("warn", String(err)));
                }
              }}
            />
          </div>
          <button
            className="m3-btn tonal"
            style={{ alignSelf: "flex-end" }}
            onClick={() => {
              if (!mcText.trim()) return;
              invoke("multi_control_adb_input", { kind: "text", text: mcText })
                .then(() => {
                  setMcText("");
                  notify("info", "Typed text on phone.");
                })
                .catch((err) => notify("warn", String(err)));
            }}
          >
            <Keyboard size={14} /> Type on Phone
          </button>
        </div>
      </div>

      <div className="m3-card">
        <div className="m3-card-head">
          <h2 className="m3-title">
            <Link2 size={17} /> Instant Tab / Link Handoff (PC → Phone)
          </h2>
        </div>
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
          <code>VideoDecoder</code> rendering on Windows are scheduled for an upcoming milestone
          release. Presets tune target bitrate, resolution cap, and FPS.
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
        <div className="m3-card-head" style={{ flexWrap: "wrap" }}>
          <h2 className="m3-title">
            <Camera size={17} /> Windows Virtual Camera (bridgerdroid_vcam.dll)
          </h2>
          <span className={`m3-assist-chip ${vcamReady ? "connected" : ""}`}>
            {vcamReady ? "COM Registered" : "Register Once"}
          </span>
        </div>
        <div className="m3-muted">{vcamMsg || "Streams live Camera2 frames to Windows Media Foundation Virtual Camera (Zoom, Discord, OBS)."}</div>
        <div className="m3-chips" style={{ flexWrap: "wrap" }}>
          <button
            className="m3-btn tonal"
            onClick={() =>
              invoke<string>("register_vcam_dll")
                .then((m) => {
                  notify("info", m);
                  setVcamReady(true);
                  setVcamMsg("Ready — select 'BridgerDroid Camera' in Zoom / Discord / OBS.");
                })
                .catch((e) => notify("warn", String(e)))
            }
          >
            Register Virtual Camera
          </button>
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
                width: 640,
                height: 480,
                fps: 24,
                torch,
                rotationDeg: 0,
                mirrorHorizontal: lens === "front",
              })
                .then(() => notify("info", "Started phone Camera2 stream -> Windows Virtual Camera!"))
                .catch((e) => notify("warn", String(e)))
            }
          >
            Start Virtual Camera
          </button>
          <button
            className="m3-btn outlined"
            onClick={() =>
              invoke("control_virtual_camera", {
                start: false,
                lens,
                width: 640,
                height: 480,
                fps: 24,
                torch: false,
                rotationDeg: 0,
                mirrorHorizontal: false,
              })
            }
          >
            Stop Camera
          </button>
        </div>
      </div>
    </>
  );
}