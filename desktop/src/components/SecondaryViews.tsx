import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  CheckSquare,
  ClipboardList,
  Code2,
  Copy,
  Crop,
  Download,
  FileArchive,
  FolderOpen,
  Gauge,
  Hand,
  Image as ImageIcon,
  Layers,
  Lock,
  MicOff,
  MonitorOff,
  Package,
  PanelLeft,
  PanelRight,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ScanText,
  Send,
  Share2,
  ShieldAlert,
  SkipBack,
  SkipForward,
  Sliders,
  Smartphone,
  Smile,
  Terminal,
  Trash2,
  Upload,
  Video,
  Volume2,
  VolumeX,
  Wand2,
  X,
  Zap,
} from "lucide-react";
import { KeycapRow, M3ToggleChip } from "./M3Controls";
import type {
  DeckImportPreview,
  DockConfig,
  GalleryItemDto,
  GallerySnapshotDto,
  PeripheralsSnapshotDto,
  ShareDropStatus,
  StorageBrowseDto,
  TransferItemDto,
} from "../types";

type NotifyFn = (kind: "info" | "warn" | "err", text: string) => void;

const WORKSPACE_SCENES = [
  {
    id: "focus",
    label: "Focus Mode",
    desc: "Switch audio to Speakers, Master 55%, enable DND",
    json: JSON.stringify({
      steps: [
        { kind: "audio_output", target: "speaker" },
        { kind: "volume", target: "__master__", value: 0.55 },
        { kind: "dnd", value: true },
      ],
    }),
  },
  {
    id: "gaming",
    label: "Gaming Mode",
    desc: "Headphones 90%, Discord 100%, Spotify 30%, DND ON",
    json: JSON.stringify({
      steps: [
        { kind: "audio_output", target: "headphone" },
        { kind: "volume", target: "__master__", value: 0.9 },
        { kind: "volume", target: "discord", value: 1.0 },
        { kind: "volume", target: "spotify", value: 0.3 },
        { kind: "dnd", value: true },
      ],
    }),
  },
  {
    id: "chill",
    label: "Chill / Break",
    desc: "Master 60%, toggle media Play/Pause, DND OFF",
    json: JSON.stringify({
      steps: [
        { kind: "volume", target: "__master__", value: 0.6 },
        { kind: "media", target: "play_pause" },
        { kind: "dnd", value: false },
      ],
    }),
  },
];

function monthLabel(sec: number): string {
  if (!sec) return "Older";
  const d = new Date(sec * 1000);
  return d.toLocaleString(undefined, { month: "short", year: "numeric" });
}

export function GalleryView({
  notify,
  askSavePath,
  onToggleAskSavePath,
}: {
  notify: NotifyFn;
  askSavePath: boolean;
  onToggleAskSavePath: (next: boolean) => void;
}) {
  const [snap, setSnap] = useState<GallerySnapshotDto | null>(null);
  const [activeBucket, setActiveBucket] = useState("");
  const [chip, setChip] = useState<"all" | "screenshots" | "camera" | "videos" | "whatsapp">("all");
  const [limit, setLimit] = useState(90);
  const [selected, setSelected] = useState<GalleryItemDto | null>(null);
  const [multiIds, setMultiIds] = useState<string[]>([]);
  const [lastClickedIdx, setLastClickedIdx] = useState<number | null>(null);
  const [focusIdx, setFocusIdx] = useState<number>(0);
  const [ocrText, setOcrText] = useState("");
  const requestedThumbs = useRef<Set<string>>(new Set());
  const dragStateRef = useRef<{
    mediaId: string;
    startX: number;
    startY: number;
    fired: boolean;
    pointerId: number;
  } | null>(null);
  const suppressClickRef = useRef(false);

  const beginGalleryPointerDrag = (mediaId: string, e: React.PointerEvent) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement | null)?.closest("button")) return;
    dragStateRef.current = {
      mediaId,
      startX: e.clientX,
      startY: e.clientY,
      fired: false,
      pointerId: e.pointerId,
    };
    invoke("gallery_prefetch_full", { mediaId }).catch(() => {});
  };

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const ds = dragStateRef.current;
      if (!ds || ds.fired || ds.pointerId !== e.pointerId) return;
      if (e.buttons !== 1) {
        dragStateRef.current = null;
        return;
      }
      const dist = Math.hypot(e.clientX - ds.startX, e.clientY - ds.startY);
      if (dist > 6) {
        ds.fired = true;
        suppressClickRef.current = true;
        const mid = ds.mediaId;
        dragStateRef.current = null;
        invoke("gallery_start_native_drag", { mediaId: mid })
          .catch((err) => notify("warn", String(err)));
      }
    };
    const clearDrag = () => {
      dragStateRef.current = null;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", clearDrag);
    window.addEventListener("pointercancel", clearDrag);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", clearDrag);
      window.removeEventListener("pointercancel", clearDrag);
    };
  }, [notify]);

  const load = () => {
    invoke<GallerySnapshotDto>("get_gallery_snapshot").then(setSnap).catch(() => {});
  };

  const refreshList = (bucket = activeBucket, reqLimit = limit) => {
    invoke("gallery_list", { bucketId: bucket, offset: 0, limit: reqLimit, includeAlbums: true }).catch((e) =>
      notify("warn", String(e))
    );
  };

  useEffect(() => {
    load();
    refreshList("", 90);
    // Fast initial hydration while empty so Gallery never lingers on (0)!
    let fastTicks = 0;
    const fastId = window.setInterval(() => {
      fastTicks += 1;
      load();
      if (fastTicks >= 8) window.clearInterval(fastId);
    }, 350);
    const id = window.setInterval(load, 1500);
    return () => {
      window.clearInterval(fastId);
      window.clearInterval(id);
    };
  }, []);

  useEffect(() => {
    const missing = (snap?.items ?? [])
      .filter((i) => !i.thumb_data_url && !requestedThumbs.current.has(i.media_id))
      .slice(0, 24)
      .map((i) => i.media_id);
    if (missing.length > 0) {
      missing.forEach((id) => requestedThumbs.current.add(id));
      invoke("gallery_thumbs", { mediaIds: missing, sizePx: 280 }).catch(() => {});
    }
  }, [snap?.items]);

  const filtered = useMemo(() => {
    const items = snap?.items ?? [];
    return items.filter((i) => {
      const b = i.bucket_name.toLowerCase();
      if (chip === "screenshots") return b.includes("screenshot") || i.filename.toLowerCase().includes("screenshot");
      if (chip === "camera") return b.includes("camera") || b.includes("dcim");
      if (chip === "videos") return i.kind === "video";
      if (chip === "whatsapp") return b.includes("whatsapp");
      return true;
    });
  }, [snap?.items, chip]);

  const months = useMemo(() => {
    const map = new Map<string, string>();
    for (const it of filtered) {
      const m = monthLabel(it.date_modified_sec);
      if (!map.has(m)) map.set(m, it.media_id);
    }
    return Array.from(map.entries());
  }, [filtered]);

  // Full keyboard navigation: Arrows, Space quick-look, Ctrl+C copy original, O OCR, Del trash, Esc close
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (filtered.length === 0) return;

      const active = selected ?? filtered[Math.min(focusIdx, filtered.length - 1)];
      if (e.key === "Escape") {
        setSelected(null);
        setMultiIds([]);
        return;
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        const next = Math.min(filtered.length - 1, (selected ? filtered.findIndex((x) => x.media_id === selected.media_id) : focusIdx) + 1);
        setFocusIdx(next);
        if (selected) setSelected(filtered[next]);
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        const next = Math.max(0, (selected ? filtered.findIndex((x) => x.media_id === selected.media_id) : focusIdx) - 1);
        setFocusIdx(next);
        if (selected) setSelected(filtered[next]);
        return;
      }
      if (e.key === " ") {
        e.preventDefault();
        setOcrText("");
        setSelected((cur) => (cur ? null : filtered[Math.min(focusIdx, filtered.length - 1)]));
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c" && active) {
        invoke("gallery_copy_or_drag", { mediaId: active.media_id })
          .then(() => notify("info", `Copied ${active.filename} (original)`))
          .catch((err) => notify("warn", String(err)));
        return;
      }
      if (e.key.toLowerCase() === "o" && active) {
        invoke<string>("ocr_gallery_item", { mediaId: active.media_id })
          .then((txt) => {
            setOcrText(txt);
            navigator.clipboard?.writeText(txt);
            notify("info", `OCR extracted ${txt.length} chars`);
          })
          .catch((err) => notify("warn", String(err)));
        return;
      }
      if (e.key === "Delete" && active) {
        invoke("gallery_action", { mediaId: active.media_id, action: "delete" })
          .then(() => {
            notify("info", "Requested delete on phone");
            setSelected(null);
          })
          .catch((err) => notify("warn", String(err)));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [filtered, focusIdx, notify, selected]);

  const handleTileClick = (item: GalleryItemDto, idx: number, shift: boolean) => {
    if (shift && lastClickedIdx !== null) {
      const [a, b] = [Math.min(lastClickedIdx, idx), Math.max(lastClickedIdx, idx)];
      const range = filtered.slice(a, b + 1).map((x) => x.media_id);
      setMultiIds((prev) => Array.from(new Set([...prev, ...range])));
      return;
    }
    if (multiIds.length > 0) {
      setMultiIds((prev) =>
        prev.includes(item.media_id) ? prev.filter((id) => id !== item.media_id) : [...prev, item.media_id]
      );
      setLastClickedIdx(idx);
      return;
    }
    setLastClickedIdx(idx);
    setOcrText("");
    setSelected(item);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {snap?.latest_screenshot && (
        <div className="m3-otp-banner">
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            {snap.latest_screenshot.preview_data_url && (
              <img
                src={snap.latest_screenshot.preview_data_url}
                alt="Latest screenshot"
                draggable={false}
                title="Drag straight to any Windows folder (100% original quality)"
                onPointerDown={(e) => beginGalleryPointerDrag(snap.latest_screenshot!.item.media_id, e)}
                style={{ width: 58, height: 58, borderRadius: 12, objectFit: "cover", cursor: "grab", userSelect: "none" }}
              />
            )}
            <div>
              <strong>Instant Phone Screenshot</strong>
              <div className="m3-mono">{snap.latest_screenshot.item.filename}</div>
            </div>
          </div>
          <div className="m3-chips" style={{ flexWrap: "wrap" }}>
            <button
              className="m3-btn"
              onClick={() =>
                invoke("gallery_copy_or_drag", { mediaId: snap.latest_screenshot!.item.media_id })
                  .then((p) => notify("info", `Ready to paste (uncompressed): ${p}`))
                  .catch((e) => notify("warn", String(e)))
              }
            >
              <Copy size={13} /> Copy
            </button>
            <button
              className="m3-btn tonal"
              onClick={() =>
                invoke<string>("ocr_latest_screenshot")
                  .then((txt) => {
                    navigator.clipboard?.writeText(txt);
                    notify("info", `Extracted ${txt.length} chars via Windows OCR & copied!`);
                  })
                  .catch((e) => notify("warn", String(e)))
              }
            >
              <ScanText size={13} /> OCR Text
            </button>
            <button className="m3-btn text" onClick={() => invoke("gallery_dismiss_screenshot").then(load)}>
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div className="m3-card">
        <div className="m3-card-head" style={{ flexWrap: "wrap" }}>
          <h2 className="m3-title">
            <ImageIcon size={17} /> Native Gallery <span className="m3-muted m3-num">({snap?.total_count ?? 0})</span>
          </h2>
          <div className="m3-chips" style={{ flexWrap: "wrap" }}>
            <span className="m3-muted m3-num" style={{ fontSize: 12 }}>
              Cache {((snap?.cache_size_bytes ?? 0) / (1024 * 1024)).toFixed(1)} MB
            </span>
            <M3ToggleChip
              checked={askSavePath}
              onChange={onToggleAskSavePath}
              label="Ask Path on Save"
            />
            <button
              className="m3-btn tonal"
              onClick={() => {
                requestedThumbs.current.clear();
                refreshList(activeBucket, limit);
              }}
            >
              <RefreshCw size={14} /> Refresh
            </button>
            <button
              className="m3-btn outlined"
              onClick={() => {
                requestedThumbs.current.clear();
                invoke("gallery_clear_cache").then(load);
              }}
            >
              Clear Cache
            </button>
          </div>
        </div>

        <div className="m3-chips" style={{ flexWrap: "wrap" }}>
          {(
            [
              ["all", "All"],
              ["screenshots", "Screenshots"],
              ["camera", "Camera"],
              ["videos", "Videos"],
              ["whatsapp", "WhatsApp"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} className={`m3-swatch ${chip === id ? "active" : ""}`} onClick={() => setChip(id)}>
              {label}
            </button>
          ))}
        </div>

        {(snap?.albums ?? []).length > 0 && (
          <div className="m3-chips" style={{ flexWrap: "wrap" }}>
            <button
              className={`m3-mini-tag ${activeBucket === "" ? "accent" : ""}`}
              onClick={() => {
                setActiveBucket("");
                requestedThumbs.current.clear();
                refreshList("", 90);
              }}
            >
              All Albums
            </button>
            {(snap?.albums ?? []).slice(0, 12).map((a) => (
              <button
                key={a.bucket_id}
                className={`m3-mini-tag ${activeBucket === a.bucket_id ? "accent" : ""}`}
                onClick={() => {
                  setActiveBucket(a.bucket_id);
                  requestedThumbs.current.clear();
                  refreshList(a.bucket_id, 90);
                }}
              >
                {a.name} · {a.item_count}
              </button>
            ))}
          </div>
        )}

        <div className="m3-gallery-wrap">
          <div style={{ flex: 1, minWidth: 0 }}>
            {filtered.length === 0 ? (
              <div style={{ padding: 36, textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
                <ImageIcon size={36} style={{ opacity: 0.35 }} />
                <div style={{ fontWeight: 600 }}>No photos in this view yet</div>
                <div className="m3-muted" style={{ fontSize: 12.5, maxWidth: 360 }}>
                  Grant &quot;Photos &amp; Videos&quot; permission on your phone, then refresh to stream thumbnails lazily.
                </div>
                <button
                  className="m3-btn tonal"
                  onClick={() => {
                    requestedThumbs.current.clear();
                    refreshList(activeBucket, limit);
                  }}
                >
                  <RefreshCw size={14} /> Refresh Gallery
                </button>
              </div>
            ) : (
              <div className="m3-gallery-justified">
                {filtered.map((item, idx) => {
                  const checked = multiIds.includes(item.media_id);
                  const focused = focusIdx === idx;
                  const ratio = item.width > 0 && item.height > 0 ? Math.max(0.55, Math.min(2.1, item.width / item.height)) : 1.0;
                  return (
                    <div
                      key={item.media_id}
                      id={`gal_${item.media_id}`}
                      className={`m3-gallery-justified-tile ${checked ? "selected" : ""}`}
                      style={{
                        flexGrow: ratio,
                        flexBasis: `${Math.round(158 * ratio)}px`,
                        outline: focused && !checked ? "2px solid color-mix(in srgb, var(--md-primary) 55%, transparent)" : undefined,
                      }}
                      draggable={false}
                      title="Click to open · Drag straight into any Windows folder (100% original quality)"
                      onPointerDown={(e) => beginGalleryPointerDrag(item.media_id, e)}
                      onClick={(e) => {
                        if (suppressClickRef.current) {
                          suppressClickRef.current = false;
                          return;
                        }
                        setFocusIdx(idx);
                        handleTileClick(item, idx, e.shiftKey);
                      }}
                    >
                      {item.thumb_data_url ? (
                        <img src={item.thumb_data_url} alt={item.filename} loading="lazy" draggable={false} />
                      ) : (
                        <div style={{ display: "grid", placeItems: "center", height: "100%" }}>
                          <ImageIcon size={22} style={{ opacity: 0.4 }} />
                        </div>
                      )}
                      <div className="m3-gallery-hover">
                        <button
                          title="Copy uncompressed original"
                          onClick={(e) => {
                            e.stopPropagation();
                            invoke("gallery_copy_or_drag", { mediaId: item.media_id })
                              .then(() => notify("info", `Copied ${item.filename}`))
                              .catch((err) => notify("warn", String(err)));
                          }}
                        >
                          <Copy size={12} />
                        </button>
                        <button
                          title="Extract text (OCR)"
                          onClick={(e) => {
                            e.stopPropagation();
                            invoke<string>("ocr_gallery_item", { mediaId: item.media_id })
                              .then((txt) => {
                                navigator.clipboard?.writeText(txt);
                                notify("info", `OCR copied ${txt.length} chars`);
                              })
                              .catch((err) => notify("warn", String(err)));
                          }}
                        >
                          <ScanText size={12} />
                        </button>
                        <button
                          title="Save full-res original"
                          onClick={(e) => {
                            e.stopPropagation();
                            invoke<string>("save_gallery_original", { mediaId: item.media_id, askPath: askSavePath })
                              .then((p) => { if (p) notify("info", `Saved -> ${p}`); })
                              .catch((err) => notify("warn", String(err)));
                          }}
                        >
                          <Download size={12} />
                        </button>
                      </div>
                      <div className="m3-gallery-badge">
                        {item.kind === "video" ? "▶ " : ""}
                        {item.filename}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {(snap?.items.length ?? 0) < (snap?.total_count ?? 0) && (
              <div style={{ display: "flex", justifyContent: "center", marginTop: 14 }}>
                <button
                  className="m3-btn outlined"
                  onClick={() => {
                    const next = limit + 90;
                    setLimit(next);
                    refreshList(activeBucket, next);
                  }}
                >
                  Load More ({snap?.items.length} / {snap?.total_count})
                </button>
              </div>
            )}
          </div>

          {months.length > 1 && (
            <div className="m3-month-scrubber">
              {months.slice(0, 14).map(([label, mediaId]) => (
                <button
                  key={label}
                  onClick={() => document.getElementById(`gal_${mediaId}`)?.scrollIntoView({ behavior: "smooth", block: "center" })}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {multiIds.length > 0 && (
        <div className="m3-multiselect-bar">
          <CheckSquare size={15} />
          <strong className="m3-num">{multiIds.length} selected</strong>
          <button
            className="m3-btn"
            style={{ padding: "6px 14px", fontSize: 12 }}
            onClick={async () => {
              let ok = 0;
              for (const id of multiIds) {
                try {
                  await invoke("save_gallery_original", { mediaId: id, askPath: false });
                  ok += 1;
                } catch {
                  // fetch queued
                }
              }
              notify("info", `Saved ${ok}/${multiIds.length} originals (others fetching from phone)`);
              setMultiIds([]);
            }}
          >
            Save All
          </button>
          <button className="m3-btn text" style={{ padding: "6px 10px", fontSize: 12 }} onClick={() => setMultiIds([])}>
            Clear
          </button>
        </div>
      )}

      {selected && (
        <div className="m3-lightbox" onClick={() => setSelected(null)}>
          <div className="m3-lightbox-card" onClick={(e) => e.stopPropagation()}>
            <div className="m3-card-head">
              <strong>{selected.filename}</strong>
              <button className="m3-btn text" onClick={() => setSelected(null)}>Close</button>
            </div>
            {selected.thumb_data_url && (
              <img
                src={selected.thumb_data_url}
                alt={selected.filename}
                draggable={false}
                title="Drag straight into any Windows folder or app (100% original quality)"
                onPointerDown={(e) => beginGalleryPointerDrag(selected.media_id, e)}
                style={{ maxHeight: "54vh", objectFit: "contain", borderRadius: 14, cursor: "grab", userSelect: "none" }}
              />
            )}
            <div className="m3-muted m3-num">
              {selected.bucket_name} · {selected.width}×{selected.height} · {(selected.size_bytes / 1024).toFixed(1)} KB
            </div>
            {ocrText && <textarea className="m3-textarea" rows={3} value={ocrText} readOnly />}
            <div className="m3-chips" style={{ flexWrap: "wrap" }}>
              <button
                className="m3-btn"
                onClick={() =>
                  invoke("gallery_copy_or_drag", { mediaId: selected.media_id })
                    .then((p) => notify("info", `Uncompressed original copied: ${p}`))
                    .catch((e) => notify("warn", String(e)))
                }
              >
                <Copy size={14} /> Copy Original
              </button>
              <button
                className="m3-btn tonal"
                onClick={() =>
                  invoke<string>("save_gallery_original", { mediaId: selected.media_id, askPath: askSavePath })
                    .then((p) => { if (p) notify("info", `Saved -> ${p}`); })
                    .catch((e) => notify("warn", String(e)))
                }
              >
                <Download size={14} /> {askSavePath ? "Save As…" : "Save to PC"}
              </button>
              <button
                className="m3-btn outlined"
                onClick={() =>
                  invoke<string>("ocr_gallery_item", { mediaId: selected.media_id })
                    .then((txt) => {
                      setOcrText(txt);
                      navigator.clipboard?.writeText(txt);
                      notify("info", "OCR text extracted & copied");
                    })
                    .catch((e) => notify("warn", String(e)))
                }
              >
                <ScanText size={14} /> OCR
              </button>
              <button
                className="m3-btn danger"
                onClick={() =>
                  invoke("gallery_action", { mediaId: selected.media_id, action: "delete" })
                    .then(() => {
                      notify("info", "Requested delete on phone");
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
    </div>
  );
}

export function FilesShareDropView({
  notify,
  downloadDir,
  watchedFolder,
  onSaveWatchedFolder,
  onChangeDownloadDir,
}: {
  notify: NotifyFn;
  downloadDir: string;
  watchedFolder: string;
  onSaveWatchedFolder: (dir: string) => void;
  onChangeDownloadDir: (dir: string) => void;
}) {
  const [sd, setSd] = useState<ShareDropStatus | null>(null);
  const [transfers, setTransfers] = useState<TransferItemDto[]>([]);
  const [browse, setBrowse] = useState<StorageBrowseDto | null>(null);
  const [pathInput, setPathInput] = useState("");
  const [snippet, setSnippet] = useState("");
  const [apkPath, setApkPath] = useState("");
  const [apps, setApps] = useState<string[]>([]);
  const [appFilter, setAppFilter] = useState("");
  const [watchDraft, setWatchDraft] = useState(watchedFolder);

  useEffect(() => {
    setWatchDraft(watchedFolder);
  }, [watchedFolder]);

  const load = () => {
    invoke<ShareDropStatus>("get_sharedrop_status").then(setSd).catch(() => {});
    invoke<TransferItemDto[]>("get_transfers").then(setTransfers).catch(() => {});
    invoke<StorageBrowseDto>("get_storage_browse").then(setBrowse).catch(() => {});
  };

  useEffect(() => {
    load();
    const id = window.setInterval(load, 1600);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="m3-bento">
        <div className="m3-card">
          <div className="m3-card-head">
            <h2 className="m3-title">
              <Share2 size={17} /> Zero-Install Web ShareDrop
            </h2>
            <button
              className={`m3-btn ${sd?.running ? "danger" : ""}`}
              onClick={() =>
                (sd?.running ? invoke("stop_sharedrop") : invoke("start_sharedrop", { port: 53318 }))
                  .then(load)
                  .catch((e) => notify("warn", String(e)))
              }
            >
              {sd?.running ? "Stop Portal" : "Start Portal"}
            </button>
          </div>
          <span className="m3-muted" style={{ fontSize: 12.5 }}>
            Scan from any iPhone, iPad, Mac, or guest phone on Wi-Fi — instant AirDrop-style file &amp; text sharing in Safari/Chrome.
          </span>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <M3ToggleChip
              checked={Boolean(sd?.require_approval)}
              label="Save browser uploads to Pending/"
              onChange={(next) =>
                invoke("set_sharedrop_require_approval", { required: next })
                  .then(() => {
                    load();
                    notify("info", next ? "Guest uploads route into ShareDrop/Pending" : "Guest uploads save directly to ShareDrop");
                  })
                  .catch((e) => notify("warn", String(e)))
              }
            />
          </div>
          {sd?.running && sd.qr_svg && (
            <div className="m3-qr-layout" style={{ gap: 16 }}>
              <div className="m3-qr-frame" style={{ width: 160, height: 160, padding: 12 }} dangerouslySetInnerHTML={{ __html: sd.qr_svg }} />
              <div style={{ flex: 1, minWidth: 180 }}>
                <div className="m3-mono" style={{ wordBreak: "break-all" }}>{sd.url}</div>
                <div className="m3-muted m3-num" style={{ marginTop: 4 }}>Received: {sd.received_count} file(s)</div>
                <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
                  <input className="m3-select" value={snippet} onChange={(e) => setSnippet(e.target.value)} placeholder="Share text snippet…" />
                  <button
                    className="m3-btn tonal"
                    onClick={() => {
                      if (!snippet.trim()) return;
                      invoke("sharedrop_add_snippet", { text: snippet }).then(() => {
                        setSnippet("");
                        load();
                      });
                    }}
                  >
                    Share
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="m3-card">
          <h2 className="m3-title">
            <FolderOpen size={17} /> Download Folder &amp; Build Watcher
          </h2>
          <div className="m3-field">
            <label>Received Files Directory</label>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input value={downloadDir} title={downloadDir} readOnly style={{ flex: 1, minWidth: 0, textOverflow: "ellipsis" }} />
              <button
                className="m3-btn outlined"
                style={{ flexShrink: 0 }}
                onClick={() =>
                  invoke<string | null>("pick_download_folder").then((dir) => {
                    if (dir) onChangeDownloadDir(dir);
                  })
                }
              >
                Browse
              </button>
              <button className="m3-btn outlined" style={{ flexShrink: 0 }} onClick={() => invoke("open_local_path", { path: downloadDir })}>
                Open
              </button>
            </div>
          </div>

          <div className="m3-field">
            <label>Folder Watcher (&quot;Ping Me When Done&quot;)</label>
            <span className="m3-muted" style={{ fontSize: 11.5 }}>
              Pings your phone automatically when a build, render, or download finishes in this folder.
            </span>
            <div style={{ display: "flex", gap: 8 }}>
              <input value={watchDraft} onChange={(e) => setWatchDraft(e.target.value)} placeholder="Leave blank to disable" />
              <button
                className="m3-btn outlined"
                onClick={() =>
                  invoke<string | null>("pick_download_folder").then((dir) => {
                    if (dir) {
                      setWatchDraft(dir);
                      onSaveWatchedFolder(dir);
                    }
                  })
                }
              >
                Pick
              </button>
              <button className="m3-btn tonal" onClick={() => onSaveWatchedFolder(watchDraft)}>
                Save
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* APK Sideloader & App Backup */}
      <div className="m3-card">
        <div className="m3-card-head" style={{ flexWrap: "wrap" }}>
          <h2 className="m3-title">
            <Package size={17} /> ADB APK Sideloader &amp; Quick App Backup
          </h2>
          <button
            className="m3-btn outlined"
            onClick={() =>
              invoke<string[]>("list_phone_apps_adb")
                .then((list) => {
                  setApps(list);
                  notify("info", `Listed ${list.length} user apps`);
                })
                .catch((e) => notify("warn", String(e)))
            }
          >
            <Smartphone size={14} /> List Phone Apps
          </button>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <input className="m3-select" value={apkPath} onChange={(e) => setApkPath(e.target.value)} placeholder="C:\path\to\app.apk" />
          <button
            className="m3-btn"
            disabled={!apkPath.trim()}
            onClick={() =>
              invoke<string>("install_apk_adb", { apkPath: apkPath.trim() })
                .then((msg) => notify("info", msg))
                .catch((e) => notify("warn", String(e)))
            }
          >
            <Upload size={14} /> Install APK
          </button>
        </div>
        {apps.length > 0 && (
          <>
            <input className="m3-select" style={{ maxWidth: 280 }} value={appFilter} onChange={(e) => setAppFilter(e.target.value)} placeholder="Filter package name…" />
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, maxHeight: 160, overflowY: "auto" }}>
              {apps
                .filter((p) => !appFilter || p.toLowerCase().includes(appFilter.toLowerCase()))
                .slice(0, 40)
                .map((pkg) => (
                  <button
                    key={pkg}
                    className="m3-swatch"
                    style={{ fontSize: 11.5 }}
                    onClick={() =>
                      invoke<string>("backup_app_apk_adb", { package: pkg })
                        .then((out) => notify("info", `Backed up ${pkg} -> ${out}`))
                        .catch((e) => notify("warn", String(e)))
                    }
                  >
                    <Download size={11} /> {pkg}
                  </button>
                ))}
            </div>
          </>
        )}
      </div>

      {/* Transfers & Storage Drawer */}
      <div className="m3-bento">
        <div className="m3-card">
          <div className="m3-card-head" style={{ flexWrap: "wrap", gap: 8 }}>
            <h2 className="m3-title">
              <FileArchive size={17} /> File Transfers ({transfers.length})
            </h2>
            <button
              className="m3-btn"
              style={{ padding: "6px 13px", fontSize: 12 }}
              onClick={() =>
                invoke<string>("pick_and_send_file_to_phone")
                  .then((p) => {
                    if (p) {
                      load();
                      notify("info", `Sending ${p.split(/[\\/]/).pop()} to phone…`);
                    }
                  })
                  .catch((e) => notify("warn", String(e)))
              }
            >
              <Upload size={13} /> Send File to Phone
            </button>
          </div>
          {transfers.length === 0 ? (
            <div style={{ padding: 22, textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
              <Share2 size={28} style={{ opacity: 0.35 }} />
              <span className="m3-muted" style={{ fontSize: 12.5 }}>
                Received files save to <strong>{downloadDir || "Downloads\\BridgerDroid"}</strong> with an instant Windows toast (Open File / Show in Folder).
              </span>
              {!sd?.running && (
                <button
                  className="m3-btn tonal"
                  style={{ padding: "6px 14px", fontSize: 12 }}
                  onClick={() => invoke("start_sharedrop", { port: 53318 }).then(load)}
                >
                  Open ShareDrop QR
                </button>
              )}
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 300, overflowY: "auto" }}>
              {transfers.map((t) => {
                const pct = t.total_bytes > 0 ? Math.min(100, Math.round((t.transferred_bytes / t.total_bytes) * 100)) : t.state === "completed" ? 100 : 0;
                return (
                  <div key={t.transfer_id} className="m3-card tonal" style={{ padding: 11, gap: 6 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, fontSize: 12.5 }}>
                      <strong style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.filename}</strong>
                      <span className={`m3-mini-tag ${t.state === "completed" ? "ok" : t.state === "failed" ? "warn" : "accent"}`}>
                        {t.state === "active" ? `${pct}%` : t.state}
                      </span>
                    </div>
                    {t.state === "active" && (
                      <div style={{ height: 5, borderRadius: 99, background: "var(--surface-control)", overflow: "hidden" }}>
                        <div style={{ height: "100%", width: `${pct}%`, background: "var(--accent)", transition: "width 120ms linear" }} />
                      </div>
                    )}
                    <div className="m3-muted m3-num" style={{ fontSize: 11.5 }}>
                      {t.direction === "receive" ? "From Phone" : "To Phone"} · {(t.transferred_bytes / 1024).toFixed(0)} / {Math.max(1, Math.round(t.total_bytes / 1024))} KB
                      {t.speed_kbps > 0 ? ` · ${t.speed_kbps} KB/s` : ""}
                      {t.error ? ` · ${t.error}` : ""}
                    </div>
                    {t.state === "awaiting_approval" && (
                      <div className="m3-chips" style={{ marginTop: 4 }}>
                        <button
                          className="m3-btn"
                          style={{ padding: "4px 12px", fontSize: 11.5 }}
                          onClick={() =>
                            invoke("approve_transfer", { transferId: t.transfer_id })
                              .then(load)
                              .catch((e) => notify("warn", String(e)))
                          }
                        >
                          Accept File
                        </button>
                        <button
                          className="m3-btn danger"
                          style={{ padding: "4px 10px", fontSize: 11.5 }}
                          onClick={() =>
                            invoke("reject_transfer", { transferId: t.transfer_id })
                              .then(load)
                              .catch((e) => notify("warn", String(e)))
                          }
                        >
                          Decline
                        </button>
                      </div>
                    )}
                    {t.state === "completed" && t.direction === "receive" && t.local_path && (
                      <div className="m3-chips" style={{ marginTop: 2 }}>
                        <button
                          className="m3-btn tonal"
                          style={{ padding: "4px 10px", fontSize: 11.5 }}
                          onClick={() => invoke("open_local_path", { path: t.local_path }).catch((e) => notify("warn", String(e)))}
                        >
                          Open File
                        </button>
                        <button
                          className="m3-btn outlined"
                          style={{ padding: "4px 10px", fontSize: 11.5 }}
                          onClick={() => invoke("show_file_in_folder", { path: t.local_path }).catch((e) => notify("warn", String(e)))}
                        >
                          <FolderOpen size={12} /> Show in Folder
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="m3-card">
          <div className="m3-card-head">
            <h2 className="m3-title">Quick Phone Storage Drawer</h2>
            <button
              className="m3-btn outlined"
              onClick={() => invoke("browse_phone_storage", { path: pathInput }).catch((e) => notify("warn", String(e)))}
            >
              Browse
            </button>
          </div>
          <input className="m3-select" value={pathInput} onChange={(e) => setPathInput(e.target.value)} placeholder="/sdcard/Download" />
          <div style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: 230, overflowY: "auto" }}>
            {(browse?.entries ?? []).map((e) => (
              <div key={e.path} className="m3-row" style={{ fontSize: 12.5, padding: "4px 6px" }}>
                <span style={{ cursor: e.is_dir ? "pointer" : "default", fontWeight: e.is_dir ? 600 : 400 }} onClick={() => {
                  if (e.is_dir) {
                    setPathInput(e.path);
                    invoke("browse_phone_storage", { path: e.path });
                  }
                }}>
                  {e.is_dir ? "📁 " : "📄 "}
                  {e.name}
                </span>
                {!e.is_dir && <span className="m3-muted m3-num">{(e.size_bytes / 1024).toFixed(0)} KB</span>}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function dockTileIcon(id: string, label: string, kind: string) {
  const k = `${id} ${label}`.toLowerCase();
  if (k.includes("snip") || k.includes("shot")) return Crop;
  if (k.includes("lock")) return Lock;
  if (k.includes("monitor") || k.includes("display")) return MonitorOff;
  if (k.includes("task")) return Gauge;
  if (k.includes("emoji")) return Smile;
  if (k.includes("clip")) return ClipboardList;
  if (k.includes("prev")) return SkipBack;
  if (k.includes("next")) return SkipForward;
  if (k.includes("play") || k.includes("pause")) return Play;
  if (k.includes("mute") && k.includes("mic")) return MicOff;
  if (k.includes("mute") || k.includes("vol")) return Volume2;
  if (k.includes("close tab")) return X;
  if (k.includes("new tab")) return Plus;
  if (k.includes("reopen")) return RotateCcw;
  if (k.includes("left")) return PanelLeft;
  if (k.includes("right")) return PanelRight;
  if (k.includes("desk")) return Layers;
  if (k.includes("cam")) return Video;
  if (k.includes("hand")) return Hand;
  if (k.includes("format")) return Wand2;
  if (k.includes("comment")) return Code2;
  if (k.includes("save")) return Save;
  if (kind === "termux" || k.includes("term")) return Terminal;
  return Zap;
}

export function DockAudioView({ notify }: { notify: NotifyFn }) {
  const [snap, setSnap] = useState<PeripheralsSnapshotDto | null>(null);
  const [activePageIdx, setActivePageIdx] = useState(0);
  const [editMode, setEditMode] = useState(false);
  const [addingTile, setAddingTile] = useState(false);
  const [newLabel, setNewLabel] = useState("");
  const [newPayload, setNewPayload] = useState("Ctrl+Alt+T");
  const [newKind, setNewKind] = useState("hotkey");
  const [termuxScript, setTermuxScript] = useState("~/.shortcuts/tasks/backup.sh");
  const [deckPreview, setDeckPreview] = useState<DeckImportPreview | null>(null);
  const [termuxArgs, setTermuxArgs] = useState("");

  const loadFresh = () => {
    invoke<PeripheralsSnapshotDto>("get_peripherals_snapshot", { forceRefresh: true }).then(setSnap).catch(() => {});
  };

  const load = () => {
    invoke<PeripheralsSnapshotDto>("get_peripherals_snapshot", { forceRefresh: false }).then(setSnap).catch(() => {});
  };

  useEffect(() => {
    loadFresh();
    const id = window.setInterval(load, 1800);
    return () => window.clearInterval(id);
  }, []);

  const dock: DockConfig | undefined = snap?.dock;
  const page = dock?.pages[activePageIdx] ?? dock?.pages[0];

  const handleAddTile = () => {
    if (!dock || !page || !newLabel.trim() || !newPayload.trim()) return;
    const nextPages = dock.pages.map((p) =>
      p.id === page.id
        ? {
            ...p,
            tiles: [
              ...p.tiles,
              {
                id: `custom_${Date.now()}`,
                label: newLabel.trim(),
                icon: "zap",
                color: "#727CF5",
                action_kind: newKind,
                payload: newPayload.trim(),
                confirm: newKind === "power",
              },
            ],
          }
        : p
    );
    invoke("save_dock_config", { config: { ...dock, revision: dock.revision + 1, pages: nextPages } })
      .then(() => {
        setNewLabel("");
        setAddingTile(false);
        load();
        notify("info", "Added custom tile & synced to phone!");
      })
      .catch((e) => notify("warn", String(e)));
  };

  const handleDeleteTile = (tileId: string) => {
    if (!dock || !page) return;
    const nextPages = dock.pages.map((p) =>
      p.id === page.id ? { ...p, tiles: p.tiles.filter((t) => t.id !== tileId) } : p
    );
    invoke("save_dock_config", { config: { ...dock, revision: dock.revision + 1, pages: nextPages } })
      .then(load)
      .catch((e) => notify("warn", String(e)));
  };

  const focusName = snap?.active_foreground_process
    ? snap.active_foreground_process.replace(/\.exe$/i, "").replace(/^./, (c) => c.toUpperCase())
    : "";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="m3-card">
        <div className="m3-card-head" style={{ flexWrap: "wrap" }}>
          <h2 className="m3-title">
            <Layers size={17} /> One-Tap Workspace Scenes
          </h2>
          <div className="m3-chips" style={{ flexWrap: "wrap" }}>
            <button
              className="m3-btn outlined"
              onClick={() =>
                invoke<string>("export_deck_file", { pageId: null })
                  .then((p) => notify("info", `Exported .bdeck -> ${p}`))
                  .catch((e) => notify("warn", String(e)))
              }
            >
              Export .bdeck
            </button>
            <button
              className="m3-btn outlined"
              onClick={() =>
                invoke<DeckImportPreview | null>("preview_deck_file")
                  .then((prev) => {
                    if (prev) setDeckPreview(prev);
                  })
                  .catch((e) => notify("warn", String(e)))
              }
            >
              Import .bdeck
            </button>
            <button className="m3-btn tonal" onClick={() => invoke("push_dock_to_phone").then(() => notify("info", "Synced Dock to phone"))}>
              Push to Phone
            </button>
          </div>
        </div>
        <div className="m3-bento" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
          {WORKSPACE_SCENES.map((sc) => (
            <button
              key={sc.id}
              className="m3-dock-tile"
              style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}
              onClick={() =>
                invoke("run_workspace_scene", { sceneJson: sc.json })
                  .then(() => notify("info", `Activated ${sc.label}`))
                  .catch((e) => notify("warn", String(e)))
              }
            >
              <span
                className="m3-dock-icon"
                style={{
                  background: "color-mix(in srgb, var(--md-primary) 16%, transparent)",
                  color: "var(--md-primary)",
                }}
              >
                <Play size={15} />
              </span>
              <div style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
                <strong style={{ fontSize: 13.5 }}>{sc.label}</strong>
                <span className="m3-muted" style={{ fontSize: 11.5, lineHeight: 1.4 }}>{sc.desc}</span>
              </div>
            </button>
          ))}
        </div>
      </div>

      <div className="m3-bento">
        <div className="m3-card">
          <div className="m3-card-head" style={{ flexWrap: "wrap" }}>
            <h2 className="m3-title">
              <Sliders size={17} /> PC Dock Pages
            </h2>
            <div className="m3-chips" style={{ flexWrap: "wrap" }}>
              {focusName && <span className="m3-mini-tag accent">Auto-switch: {focusName}</span>}
              <button className="m3-btn outlined" style={{ padding: "5px 12px", fontSize: 12 }} onClick={() => setAddingTile((v) => !v)}>
                <Plus size={13} /> Add Tile
              </button>
              <button className={`m3-btn ${editMode ? "tonal" : "outlined"}`} style={{ padding: "5px 12px", fontSize: 12 }} onClick={() => setEditMode((v) => !v)}>
                {editMode ? "Done" : "Edit"}
              </button>
            </div>
          </div>
          {addingTile && (
            <div className="m3-card tonal" style={{ padding: 12, gap: 8 }}>
              <div className="m3-fields-row">
                <input className="m3-select" placeholder="Tile label (e.g. Mute Mic)" value={newLabel} onChange={(e) => setNewLabel(e.target.value)} />
                <input className="m3-select" placeholder="Payload (e.g. Ctrl+Shift+M)" value={newPayload} onChange={(e) => setNewPayload(e.target.value)} />
              </div>
              <div className="m3-chips" style={{ flexWrap: "wrap" }}>
                {(["hotkey", "power", "media", "url"] as const).map((k) => (
                  <button key={k} className={`m3-swatch ${newKind === k ? "active" : ""}`} style={{ textTransform: "capitalize" }} onClick={() => setNewKind(k)}>
                    {k}
                  </button>
                ))}
                <button className="m3-btn" style={{ padding: "5px 14px", fontSize: 12 }} onClick={handleAddTile}>Save Tile</button>
              </div>
            </div>
          )}
          <div className="m3-chips" style={{ flexWrap: "wrap" }}>
            {(dock?.pages ?? []).map((p, idx) => {
              const short = p.name
                .replace(/^Windows\s+/i, "")
                .replace(/\s*&\s*(Audio|Productivity|Calls|Creator)$/i, "")
                .replace(/^Developer$/i, "Dev");
              return (
                <button
                  key={p.id}
                  className={`m3-swatch ${idx === activePageIdx ? "active" : ""}`}
                  title={p.name}
                  onClick={() => setActivePageIdx(idx)}
                >
                  {short}
                </button>
              );
            })}
          </div>
          {page && (
            <div className="m3-dock-grid">
              {page.tiles.map((t) => {
                const IconComp = dockTileIcon(t.id, t.label, t.action_kind);
                return (
                  <div key={t.id} className="m3-dock-tile" style={{ position: "relative" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                      <span
                        className="m3-dock-icon"
                        style={{
                          background: `color-mix(in srgb, ${t.color || "#727CF5"} 18%, transparent)`,
                          color: t.color || "var(--md-primary)",
                        }}
                      >
                        <IconComp size={16} />
                      </span>
                      {editMode && (
                        <button className="m3-win-btn close" title="Remove tile" onClick={() => handleDeleteTile(t.id)}>
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 5, minWidth: 0 }}>
                      <strong style={{ fontSize: 13.5, letterSpacing: "-0.01em" }}>{t.label}</strong>
                      <KeycapRow actionKind={t.action_kind} payload={t.payload} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="m3-card">
          <h2 className="m3-title">
            <Volume2 size={17} /> Per-App Windows Audio Mixer
          </h2>
          <div className="m3-row">
            <strong>Master</strong>
            <div style={{ display: "flex", alignItems: "center", gap: 8, width: "62%" }}>
              <button
                className="m3-win-btn"
                title={snap?.mixer.master_muted ? "Unmute Master" : "Mute Master"}
                onClick={() =>
                  invoke("set_audio_volume", {
                    targetId: "__master__",
                    volume: null,
                    muted: !(snap?.mixer.master_muted ?? false),
                    setDefaultOutput: false,
                  }).then(load)
                }
              >
                {snap?.mixer.master_muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
              </button>
              <input
                type="range"
                className="m3-range"
                min={0}
                max={1}
                step={0.02}
                value={snap?.mixer.master_volume ?? 0.5}
                onChange={(e) =>
                  invoke("set_audio_volume", {
                    targetId: "__master__",
                    volume: Number(e.target.value),
                    muted: null,
                    setDefaultOutput: false,
                  }).then(load)
                }
              />
              <span className="m3-muted m3-num" style={{ width: 34, textAlign: "right" }}>
                {Math.round((snap?.mixer.master_volume ?? 0) * 100)}%
              </span>
            </div>
          </div>
          {(snap?.mixer.sessions ?? []).length === 0 ? (
            <div className="m3-card tonal" style={{ padding: 12, textAlign: "center" }}>
              <span className="m3-muted" style={{ fontSize: 12 }}>
                No apps are playing audio right now — sliders appear here automatically when media starts.
              </span>
            </div>
          ) : (snap?.mixer.sessions ?? []).map((s) => (
            <div className="m3-row" key={s.session_id}>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 140 }}>
                {s.app_name}
              </span>
              <div style={{ display: "flex", alignItems: "center", gap: 8, width: "62%" }}>
                <button
                  className="m3-win-btn"
                  onClick={() =>
                    invoke("set_audio_volume", {
                      targetId: s.session_id,
                      volume: null,
                      muted: !s.muted,
                      setDefaultOutput: false,
                    }).then(load)
                  }
                >
                  {s.muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                </button>
                <input
                  type="range"
                  className="m3-range"
                  min={0}
                  max={1}
                  step={0.02}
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
                <span className="m3-muted m3-num" style={{ width: 34, textAlign: "right" }}>
                  {Math.round(s.volume * 100)}%
                </span>
              </div>
            </div>
          ))}
          <div style={{ borderTop: "1px solid color-mix(in srgb, var(--md-outline) 26%, transparent)", paddingTop: 10 }}>
            <strong style={{ fontSize: 12.5 }}>Output Device</strong>
            <div className="m3-chips" style={{ flexWrap: "wrap", marginTop: 6 }}>
              {(snap?.mixer.outputs ?? []).map((o) => (
                <button
                  key={o.endpoint_id}
                  className={`m3-swatch ${o.is_default ? "active" : ""}`}
                  style={{ fontSize: 11.5 }}
                  onClick={() =>
                    invoke("set_audio_volume", {
                      targetId: o.endpoint_id,
                      volume: null,
                      muted: null,
                      setDefaultOutput: true,
                    }).then(load)
                  }
                >
                  {o.name}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="m3-card">
        <h2 className="m3-title">
          <Terminal size={17} /> Termux Power-User Hook
        </h2>
        <div className="m3-fields-row">
          <div className="m3-field">
            <label>Script Path on Android</label>
            <input value={termuxScript} onChange={(e) => setTermuxScript(e.target.value)} />
          </div>
          <div className="m3-field">
            <label>Arguments</label>
            <input value={termuxArgs} onChange={(e) => setTermuxArgs(e.target.value)} placeholder="optional" />
          </div>
          <button
            className="m3-btn tonal"
            style={{ alignSelf: "flex-end" }}
            onClick={() =>
              invoke("trigger_termux_command", {
                scriptPath: termuxScript,
                arguments: termuxArgs,
                label: "PC Trigger",
                background: true,
              })
                .then(() => notify("info", "Dispatched Termux script"))
                .catch((e) => notify("warn", String(e)))
            }
          >
            <Send size={14} /> Run in Termux
          </button>
        </div>
      </div>

      {deckPreview && (
        <div className="m3-drawer-backdrop" onClick={() => setDeckPreview(null)}>
          <div className="m3-drawer" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 520 }}>
            <div className="m3-drawer-sticky-head">
              <div className="m3-card-head">
                <div>
                  <h2 className="m3-title">
                    <ShieldAlert size={17} /> Review Community .bdeck
                  </h2>
                  <span className="m3-muted m3-num" style={{ fontSize: 12 }}>
                    {deckPreview.page_count} page(s) · {deckPreview.tile_count} tile(s)
                    {deckPreview.risky_count > 0 ? ` · ${deckPreview.risky_count} privileged action(s)` : " · Safe hotkeys/media only"}
                  </span>
                </div>
                <button className="m3-win-btn" onClick={() => setDeckPreview(null)}><X size={16} /></button>
              </div>
            </div>
            {deckPreview.risky_count > 0 && (
              <div className="m3-banner warn" style={{ margin: 0 }}>
                <span>Inspect highlighted shell, power, or Termux commands carefully before approving.</span>
              </div>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 360, overflowY: "auto" }}>
              {deckPreview.items.map((it, i) => (
                <div
                  key={`${it.page_name}_${it.tile_label}_${i}`}
                  className="m3-row"
                  style={{
                    padding: "8px 10px",
                    borderRadius: 10,
                    background: "var(--md-surface-high)",
                    borderLeft: it.risky ? "3px solid var(--warn)" : "3px solid var(--outline-subtle)",
                    alignItems: "flex-start",
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 600, fontSize: 12.5 }}>
                      {it.tile_label} <span className="m3-muted" style={{ fontWeight: 400 }}>· {it.page_name}</span>
                    </div>
                    <div className="m3-mono m3-muted" style={{ fontSize: 11, wordBreak: "break-all" }}>
                      {it.payload}
                    </div>
                  </div>
                  <span className={`m3-mini-tag ${it.risky ? "warn" : ""}`}>{it.action_kind}</span>
                </div>
              ))}
            </div>
            <div className="m3-chips" style={{ justifyContent: "flex-end", marginTop: 8 }}>
              <button className="m3-btn outlined" onClick={() => setDeckPreview(null)}>Cancel</button>
              <button
                className="m3-btn"
                onClick={() => {
                  const raw = deckPreview.raw_json;
                  invoke("import_deck_json_confirmed", { rawJson: raw })
                    .then(() => {
                      setDeckPreview(null);
                      load();
                      notify("info", "Approved & imported .bdeck!");
                    })
                    .catch((e) => notify("warn", String(e)));
                }}
              >
                Approve &amp; Import
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
