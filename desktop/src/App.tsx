import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  Activity,
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Bell,
  Camera,
  Check,
  CheckCircle2,
  ClipboardCopy,
  FolderOpen,
  Globe,
  HeartPulse,
  HelpCircle,
  Image as ImageIcon,
  Layers,
  Laptop,
  LayoutGrid,
  Link2,
  Lock,
  Mail,
  Minus,
  MonitorOff,
  MonitorSmartphone,
  Moon,
  Palette,
  Pause,
  Pencil,
  PhoneCall,
  Pin,
  Play,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Settings as SettingsIcon,
  Share2,
  Shield,
  ShieldAlert,
  SkipBack,
  SkipForward,
  Sliders,
  Smartphone,
  Sparkles,
  Square,
  StickyNote,
  Trash2,
  Undo2,
  Upload,
  Usb,
  VideoOff,
  Volume2,
  VolumeX,
  Wifi,
  X,
} from "lucide-react";
import { applyMaterialYouTheme, ACCENT_PRESETS } from "./theme";
import { CommandPalette, type PaletteAction } from "./components/CommandPalette";
import { NotificationsView } from "./components/NotificationsView";
import { CallsSmsView } from "./components/CallsSmsView";
import { MirrorPeripheralsView } from "./components/MirrorPeripheralsView";
import { DockAudioView, FilesShareDropView, GalleryView } from "./components/SecondaryViews";
import { SetupWizard } from "./components/SetupWizard";
import { friendlyDeviceName, M3Select, M3ToggleChip } from "./components/M3Controls";
import { M3Switch, SettingToggleRow, SidebarDevicePill } from "./components/BridgerPrimitives";
import { t } from "./i18n";
import { detectClipChips } from "./utils/smartClip";
import type {
  AppSettings,
  ClipboardHistoryItem,
  CommsSnapshotDto,
  DashboardSnapshot,
  GallerySnapshotDto,
  LogEntry,
  PairingPayloadInfo,
  PeripheralsSnapshotDto,
  ScratchpadState,
  TransferItemDto,
  UpdateCheckResult,
} from "./types";

type NavTab =
  | "home"
  | "notifications"
  | "calls"
  | "clipboard"
  | "gallery"
  | "files"
  | "dock"
  | "mirror"
  | "health"
  | "settings";

function BridgerDroidLogo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" fill="none">
      <rect width="100" height="100" rx="24" fill="#121420" />
      <path d="M 21 76 A 29 32 0 0 1 79 76" stroke="#727CF5" strokeWidth="13" strokeLinecap="round" />
      <path d="M 21 48 A 21 21 0 1 1 36 67" stroke="#121420" strokeWidth="20" strokeLinecap="round" />
      <path d="M 21 48 A 21 21 0 1 1 36 67" stroke="#FFFFFF" strokeWidth="13" strokeLinecap="round" />
    </svg>
  );
}

const TAB_META: Record<NavTab, { title: string; subtitle: string }> = {
  home: { title: "Home", subtitle: "Live link telemetry, ongoing events, readiness & pairing" },
  notifications: { title: "Notifications", subtitle: "Single-alert mirroring, strict style modes & rules drawer" },
  calls: { title: "Calls & SMS", subtitle: "Incoming calls, SMS composer, ringer & Find My Phone" },
  clipboard: { title: "Clipboard & OTP", subtitle: "Zero-button two-way sync, smart chips & Paste Stack" },
  gallery: { title: "Gallery", subtitle: "MediaStore photos & videos — 100% uncompressed originals" },
  files: { title: "Files & ShareDrop", subtitle: "LAN QR portal, folder watcher & APK sideloader" },
  dock: { title: "PC Dock & Audio", subtitle: "Workspace scenes, Core Audio mixer, .bdeck & Termux" },
  mirror: { title: "Mirror & Cam", subtitle: "H.264 mirroring, Virtual Camera, RNNoise Mic & Multi Control" },
  health: { title: "Health & Logs", subtitle: "Firewall, ADB permission booster, ping & live diagnostics" },
  settings: { title: "Settings", subtitle: "Material You wallpaper sync, Game Mode, Battery Guardian & updates" },
};

export default function App() {
  const [tab, setTab] = useState<NavTab>("home");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [edgeActive, setEdgeActive] = useState(false);
  const [dash, setDash] = useState<DashboardSnapshot | null>(null);
  const [comms, setComms] = useState<CommsSnapshotDto | null>(null);
  const [periph, setPeriph] = useState<PeripheralsSnapshotDto | null>(null);
  const [pairing, setPairing] = useState<PairingPayloadInfo | null>(null);
  const [clipHistory, setClipHistory] = useState<ClipboardHistoryItem[]>([]);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [clipDraft, setClipDraft] = useState("");
  const [clipSensitive, setClipSensitive] = useState(false);
  const [manualIp, setManualIp] = useState("");
  const [manualPort, setManualPort] = useState("53317");
  const [manualPin, setManualPin] = useState("");
  const [showPairCard, setShowPairCard] = useState(false);
  const [setupDrawerOpen, setSetupDrawerOpen] = useState(false);
  const [homeCustomizeOpen, setHomeCustomizeOpen] = useState(false);
  const [portDraft, setPortDraft] = useState("53317");
  const [scratchpadOpen, setScratchpadOpen] = useState(false);
  const [scratchpad, setScratchpad] = useState<ScratchpadState>({ content: "", revision: 0, updated_unix_ms: 0, snippets: [] });
  const [newSnippetDraft, setNewSnippetDraft] = useState("");
  const [homeGallery, setHomeGallery] = useState<GallerySnapshotDto | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [modulesDrawerOpen, setModulesDrawerOpen] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardDismissed, setWizardDismissed] = useState(false);
  const [selfTest, setSelfTest] = useState<{ checks: Array<{ name: string; ok: boolean; detail: string }>; redacted_report: string } | null>(null);
  const [runningSelfTest, setRunningSelfTest] = useState(false);
  const [remoteIpDraft, setRemoteIpDraft] = useState("");
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [updatePromptOpen, setUpdatePromptOpen] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [fbCat, setFbCat] = useState<"bug" | "crash" | "feature" | "help" | "praise">("bug");
  const [fbMsg, setFbMsg] = useState("");
  const [fbContact, setFbContact] = useState("");
  const [fbDiag, setFbDiag] = useState(true);
  const [fbSending, setFbSending] = useState(false);
  const [banner, setBanner] = useState<{ kind: "info" | "warn" | "err"; text: string } | null>(null);
  const [undoToast, setUndoToast] = useState<{ text: string; undo: () => void } | null>(null);
  const [recentReceived, setRecentReceived] = useState<TransferItemDto | null>(null);
  const [recentSentTransfers, setRecentSentTransfers] = useState<TransferItemDto[]>([]);
  const [dragHover, setDragHover] = useState(false);
  const [dragCount, setDragCount] = useState(0);
  const [queuedDropPaths, setQueuedDropPaths] = useState<string[]>([]);
  const [pingLabel, setPingLabel] = useState<string | null>(null);
  const [pingBusy, setPingBusy] = useState(false);
  const pingTimerRef = useRef<number | null>(null);
  const [urlBeamOpen, setUrlBeamOpen] = useState(false);
  const [urlBeamDraft, setUrlBeamDraft] = useState("");
  const [urlBeamBusy, setUrlBeamBusy] = useState(false);
  const [txFlash, setTxFlash] = useState(false);
  const lastActivitySig = useRef<string>("");
  const seenTransferIds = useRef<Set<string>>(new Set());
  const autoUpdateRan = useRef(false);
  const connectedRef = useRef(false);

  const notify = useCallback((kind: "info" | "warn" | "err", text: string) => {
    setBanner({ kind, text });
    window.setTimeout(() => setBanner((b) => (b?.text === text ? null : b)), 4200);
  }, []);

  const notifyUndo = useCallback((text: string, undo: () => void) => {
    setUndoToast({ text, undo });
    window.setTimeout(() => setUndoToast((u) => (u?.text === text ? null : u)), 5200);
  }, []);

  const refreshCore = useCallback(() => {
    invoke<DashboardSnapshot>("get_dashboard_snapshot").then(setDash).catch(() => {});
    invoke<CommsSnapshotDto>("get_comms_snapshot").then(setComms).catch(() => {});
    invoke<TransferItemDto[]>("get_transfers")
      .then((list) => {
        setRecentSentTransfers(list.filter((tr) => tr.direction === "send" && !tr.is_drag_stage).slice(0, 3));
        const latest = list.find(
          (tr) => tr.direction === "receive" && tr.state === "completed" && !tr.is_drag_stage && tr.local_path
        );
        if (latest && !seenTransferIds.current.has(latest.transfer_id)) {
          seenTransferIds.current.add(latest.transfer_id);
          if (Math.floor(Date.now() / 1000) - latest.started_unix <= 60) {
            setRecentReceived(latest);
          }
        }
      })
      .catch(() => {});
  }, []);

  const refreshExtra = useCallback(() => {
    if (tab === "clipboard" || tab === "home") {
      invoke<ClipboardHistoryItem[]>("get_clipboard_history").then(setClipHistory).catch(() => {});
    }
    if (tab === "health") {
      invoke<LogEntry[]>("get_diagnostics_logs").then(setLogs).catch(() => {});
    }
    if (tab === "home" || paletteOpen) {
      invoke<PeripheralsSnapshotDto>("get_peripherals_snapshot", { forceRefresh: false, includeFrames: false }).then(setPeriph).catch(() => {});
    }
    if (tab === "home") {
      invoke<GallerySnapshotDto>("get_gallery_snapshot").then(setHomeGallery).catch(() => {});
    }
  }, [tab, paletteOpen]);

  const openScratchpad = useCallback(() => {
    invoke<ScratchpadState>("get_scratchpad").then(setScratchpad).catch(() => {});
    setScratchpadOpen(true);
  }, []);

  useEffect(() => {
    refreshCore();
    refreshExtra();
    const id = window.setInterval(() => {
      refreshCore();
      refreshExtra();
    }, 1800);
    return () => window.clearInterval(id);
  }, [refreshCore, refreshExtra]);

  // Global Ctrl+K Command Palette & ? Keyboard Shortcuts Modal
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShortcutsOpen(false);
        setPaletteOpen((v) => !v);
        return;
      }
      if (e.key === "Escape" && shortcutsOpen) {
        e.preventDefault();
        setShortcutsOpen(false);
        return;
      }
      if (e.key === "?" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName;
        if (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          target?.isContentEditable ||
          target?.closest(".m3-stream-frame, .m3-pip-root")
        ) {
          return;
        }
        e.preventDefault();
        setPaletteOpen(false);
        setShortcutsOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shortcutsOpen]);

  useEffect(() => {
    const unEdge = listen<{ active?: boolean }>("bridgerdroid-edge-active", (ev) => {
      if (typeof ev.payload?.active === "boolean") setEdgeActive(ev.payload.active);
    });
    const unCaps = listen("bridgerdroid-peer-capabilities", () => {
      refreshCore();
    });
    return () => {
      unEdge.then((fn) => fn()).catch(() => {});
      unCaps.then((fn) => fn()).catch(() => {});
    };
  }, [refreshCore]);

  // Material You theme + optional Phone Wallpaper Seed Sync + AMOLED Pure Black + Platform chrome
  useEffect(() => {
    if (!dash) return;
    document.documentElement.setAttribute("data-platform", dash.platform || "windows");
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
  }, [dash?.platform, dash?.settings.theme, dash?.settings.accent_seed, dash?.settings.wallpaper_accent_sync, dash?.system_accent_hex, comms?.telemetry?.wallpaper_seed_hex]);

  // Subtle one-shot activity flash strictly when real transfers/clips/notifications change (0% idle jitter)
  useEffect(() => {
    const sig = `${dash?.connection.connected ? 1 : 0}:${clipHistory.length}:${comms?.notifications.length ?? 0}:${recentSentTransfers.length}`;
    if (lastActivitySig.current && lastActivitySig.current !== sig && dash?.connection.connected) {
      setTxFlash(true);
      const t = window.setTimeout(() => setTxFlash(false), 280);
      lastActivitySig.current = sig;
      return () => window.clearTimeout(t);
    }
    lastActivitySig.current = sig;
  }, [dash?.connection.connected, clipHistory.length, comms?.notifications.length, recentSentTransfers.length]);

  const submitBeamUrl = useCallback(() => {
    if (urlBeamBusy) return;
    const raw = urlBeamDraft.trim();
    if (!raw) return;
    const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw) ? raw : `https://${raw}`;
    let parsed: URL;
    try {
      parsed = new URL(candidate);
    } catch {
      notify("warn", "Enter a valid http:// or https:// URL");
      return;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      notify("warn", "Only http:// and https:// URLs can be beamed");
      return;
    }
    const host = parsed.hostname;
    const validHost = host === "localhost" || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(".");
    if (!validHost) {
      notify("warn", "Enter a valid domain or IP address");
      return;
    }
    const finalUrl = parsed.toString();
    setUrlBeamBusy(true);
    invoke("send_url_to_phone", { url: finalUrl })
      .then(() => {
        notify("info", `Beamed ${finalUrl} to phone`);
        setUrlBeamDraft("");
        setUrlBeamOpen(false);
      })
      .catch((err) => notify("warn", String(err)))
      .finally(() => setUrlBeamBusy(false));
  }, [urlBeamBusy, urlBeamDraft, notify]);

  useEffect(() => {
    if (!dash || autoUpdateRan.current || !dash.settings.auto_update_check) return;
    autoUpdateRan.current = true;
    setRemoteIpDraft(dash.settings.remote_peer_ip || "");
    setPortDraft(String(dash.settings.listen_port || 53317));
    if (!dash.settings.onboarding_done && dash.trusted_peers.length === 0 && !wizardDismissed) {
      setWizardOpen(true);
    }
    invoke<UpdateCheckResult>("check_for_updates")
      .then((res) => {
        if (res.update_available) {
          setUpdateInfo(res);
          const skipped = localStorage.getItem("bd_skipped_update_ver") || "";
          if (res.latest_version !== skipped) setUpdatePromptOpen(true);
        }
      })
      .catch(() => {});
  }, [dash, wizardDismissed]);

  const saveSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      if (!dash) return;
      const next = { ...dash.settings, ...patch };
      invoke("update_settings", { next })
        .then(() => {
          refreshCore();
          notify("info", "Settings saved");
        })
        .catch((e) => notify("err", String(e)));
    },
    [dash, notify, refreshCore]
  );

  const toggleMultiControl = useCallback(() => {
    invoke<boolean>("toggle_multi_control", { enabled: null })
      .then((active) => {
        refreshCore();
        notify("info", active ? "Multi Control ACTIVE (Ctrl+Alt+P to exit)" : "Multi Control OFF");
      })
      .catch((e) => notify("warn", String(e)));
  }, [notify, refreshCore]);

  const paletteActions = useMemo<PaletteAction[]>(() => {
    const base: PaletteAction[] = (Object.keys(TAB_META) as NavTab[]).map((id) => ({
      id: `nav_${id}`,
      label: `Go to ${TAB_META[id].title}`,
      category: "Navigation",
      run: () => setTab(id),
    }));
    base.push(
      {
        id: "act_meeting",
        label: "Toggle Meeting Mode (Stealth Toasts + DND)",
        category: "Focus",
        run: () => {
          const next = !(comms?.prefs.ultra_privacy_mode && comms?.prefs.dnd_enabled);
          invoke("set_meeting_mode", { enabled: next })
            .then(() => {
              refreshCore();
              notify("info", next ? "Meeting Mode ON (Stealth + DND)" : "Meeting Mode OFF");
            })
            .catch((e) => notify("warn", String(e)));
        },
      },
      {
        id: "act_stealth",
        label: "Toggle Ultra-Private Stealth Notifications",
        category: "Privacy",
        run: () => {
          if (!comms) return;
          const next = !comms.prefs.ultra_privacy_mode;
          invoke("update_notification_prefs", {
            prefs: { ...comms.prefs, ultra_privacy_mode: next, privacy_hide_body_in_toasts: next },
          }).then(() => {
            refreshCore();
            notify("info", next ? "Stealth Privacy ON" : "Stealth Privacy OFF");
          });
        },
      },
      {
        id: "act_scratchpad",
        label: "Open Synced Scratchpad & Snippets",
        category: "Productivity",
        run: openScratchpad,
      },
      {
        id: "act_export_profile",
        label: "Export Portable Profile (.bprofile)",
        category: "Portability",
        run: () =>
          invoke<string>("export_profile_file")
            .then((f) => f && notify("info", `Exported .bprofile → ${f}`))
            .catch((e) => notify("err", String(e))),
      },
      {
        id: "act_import_profile",
        label: "Import Portable Profile (.bprofile)",
        category: "Portability",
        run: () =>
          invoke<string>("import_profile_file")
            .then((f) => {
              if (f) {
                refreshCore();
                notify("info", `Imported .bprofile ← ${f}`);
              }
            })
            .catch((e) => notify("err", String(e))),
      },
      {
        id: "act_ring",
        label: "Ring My Phone (override silent)",
        category: "Action",
        run: () =>
          invoke("find_phone", { ringStart: true, ringerMode: null })
            .then(() => notify("info", "Ringing phone…"))
            .catch((e) => notify("warn", String(e))),
      },
      {
        id: "act_shot",
        label: "Capture PC Screenshot → Phone",
        category: "Action",
        hint: "Ctrl+Alt+S",
        run: () =>
          invoke("capture_and_send_screenshot")
            .then(() => notify("info", "Sent screenshot to phone"))
            .catch((e) => notify("warn", String(e))),
      },
      {
        id: "act_paste_stack",
        label: "Paste Stack Next Item",
        category: "Clipboard",
        hint: "Ctrl+Alt+V",
        run: () =>
          invoke("paste_stack_next")
            .then(() => notify("info", "Typed next Paste Stack item"))
            .catch((e) => notify("warn", String(e))),
      },
      {
        id: "act_test_toast",
        label: "Send Live Test Notification Toast",
        category: "Notifications",
        run: () => invoke("send_test_notification", { style: null }),
      },
      {
        id: "act_mc",
        label: "Toggle Multi Control (PC → Phone)",
        category: "Peripherals",
        hint: "Ctrl+Alt+P",
        run: toggleMultiControl,
      },
      {
        id: "act_lock",
        label: "Lock PC",
        category: "Power",
        run: () => invoke("execute_power_action", { action: "lock", commandId: null }),
      },
      {
        id: "act_mon",
        label: "Turn Off Monitor",
        category: "Power",
        run: () => invoke("execute_power_action", { action: "monitor_off", commandId: null }),
      },
      {
        id: "act_sd",
        label: "Start Zero-Install ShareDrop Portal",
        category: "Files",
        run: () => {
          invoke("start_sharedrop", { port: 53318 });
          setTab("files");
        },
      },
      {
        id: "act_hub",
        label: "Open BridgerBase Community & Help",
        category: "Community",
        run: () => invoke("open_external_url", { url: "https://bridgerbase.sensegamein.workers.dev" }),
      },
      {
        id: "act_fb",
        label: "Send Quick Feedback / Bug Report",
        category: "Community",
        run: () => setFeedbackOpen(true),
      }
    );
    for (const ep of periph?.mixer.outputs ?? []) {
      base.push({
        id: `out_${ep.endpoint_id}`,
        label: `Audio Output → ${ep.name}`,
        category: "Audio",
        run: () =>
          invoke("set_audio_volume", {
            targetId: ep.endpoint_id,
            volume: null,
            muted: null,
            setDefaultOutput: true,
          }).then(() => notify("info", `Switched output to ${ep.name}`)),
      });
    }
    for (const c of clipHistory.slice(0, 4)) {
      if (c.kind === "text" && c.text) {
        base.push({
          id: `clip_${c.id}`,
          label: `Copy Clip: ${c.text.slice(0, 46)}${c.text.length > 46 ? "…" : ""}`,
          category: "Clipboard",
          run: () =>
            invoke("copy_clipboard_item", { id: c.id })
              .then(() => notify("info", "Copied to Windows clipboard"))
              .catch(() => {}),
        });
      }
    }
    return base;
  }, [clipHistory, comms, notify, openScratchpad, periph?.mixer.outputs, refreshCore, toggleMultiControl]);

  const connected = dash?.connection.connected ?? false;
  useEffect(() => {
    connectedRef.current = connected;
  }, [connected]);

  const sendDroppedPaths = useCallback(
    async (paths: string[]) => {
      const clean = paths.filter((p) => typeof p === "string" && p.trim().length > 0);
      if (clean.length === 0) return;
      if (!connectedRef.current) {
        setQueuedDropPaths((prev) => Array.from(new Set([...prev, ...clean])));
        notify("info", `Queued ${clean.length} file${clean.length === 1 ? "" : "s"} — click Send All once connected.`);
        return;
      }
      let ok = 0;
      const failed: string[] = [];
      for (const p of clean) {
        try {
          await invoke("send_file_to_phone", { localPath: p });
          ok += 1;
        } catch {
          failed.push(p);
        }
      }
      if (failed.length > 0) {
        setQueuedDropPaths((prev) => Array.from(new Set([...prev, ...failed])));
      }
      if (ok > 0) {
        notify("info", `Sending ${ok} file${ok === 1 ? "" : "s"} to your phone${failed.length ? ` (${failed.length} queued)` : ""}.`);
        refreshCore();
      } else {
        notify("warn", `Could not start transfer — queued ${failed.length} file${failed.length === 1 ? "" : "s"}.`);
      }
    },
    [notify, refreshCore]
  );

  // Global OS drag-and-drop onto any part of BridgerDroid Desktop
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let active = true;
    getCurrentWebviewWindow()
      .onDragDropEvent((event) => {
        const p = event.payload;
        if (p.type === "enter") {
          setDragHover(true);
          setDragCount(p.paths?.length ?? 1);
        } else if (p.type === "over") {
          setDragHover(true);
        } else if (p.type === "leave") {
          setDragHover(false);
          setDragCount(0);
        } else if (p.type === "drop") {
          setDragHover(false);
          setDragCount(0);
          if (p.paths && p.paths.length > 0) {
            void sendDroppedPaths(p.paths);
          }
        }
      })
      .then((fn) => {
        if (active) unlisten = fn;
        else fn();
      })
      .catch(() => {});
    return () => {
      active = false;
      unlisten?.();
    };
  }, [sendDroppedPaths]);

  const rawTransport = dash?.connection.transport ?? "";
  const isAdbWifi = rawTransport === "ADB Wi-Fi";
  const isUsb = !isAdbWifi && rawTransport.toUpperCase().includes("USB");
  const transportLabel: "USB" | "ADB Wi-Fi" | "LAN" = isAdbWifi ? "ADB Wi-Fi" : isUsb ? "USB" : "LAN";
  const meetingOn = Boolean(comms?.prefs.ultra_privacy_mode && comms?.prefs.dnd_enabled);
  const rtt = dash?.connection.rtt_ms;
  const tel = comms?.telemetry;
  const ongoingEvents = useMemo(
    () => (comms?.notifications ?? []).filter((n) => n.is_ongoing).slice(0, 4),
    [comms?.notifications]
  );

  const showHomeCard = (key: string) => dash?.settings.home_cards?.[key] !== false;

  const DEFAULT_HOME_ORDER = [
    "drop_zone",
    "ongoing_events",
    "recent_captures",
    "latest_clipboard",
    "audio_output",
    "unread_notifications",
    "quick_controls",
    "dock_favorites",
  ];

  const HOME_CARD_OPTIONS: Array<[string, string, string]> = [
    ["drop_zone", "Quick File Drop Zone", "Drag & drop files onto BridgerDroid or pick files to send/queue"],
    ["ongoing_events", "Live Ongoing Events", "Timers, deliveries, and active phone tasks"],
    ["recent_captures", "Recent Phone Captures", "Last 4 photos & screenshots with 1-click copy"],
    ["latest_clipboard", "Latest Clipboard", "Most recent copied text or image"],
    ["audio_output", "Audio Output Switcher", "Quick speaker / headphone toggle on Home"],
    ["unread_notifications", "Unread Notifications", "Compact glance of recent phone alerts"],
    ["quick_controls", "Quick Controls Summary", "Virtual Cam, VB-Cable & Privacy status"],
    ["dock_favorites", "PC Quick Actions", "1-click Lock, Display Off, Sleep, Mute & ShareDrop shortcuts"],
  ];

  const homeCardOrder = useMemo(() => {
    const saved = dash?.settings.home_card_order ?? [];
    const merged: string[] = [];
    for (const k of saved) {
      if (DEFAULT_HOME_ORDER.includes(k) && !merged.includes(k)) merged.push(k);
    }
    for (const k of DEFAULT_HOME_ORDER) {
      if (!merged.includes(k)) merged.push(k);
    }
    return merged;
  }, [dash?.settings.home_card_order]);

  const moveHomeCard = (key: string, delta: -1 | 1) => {
    const next = [...homeCardOrder];
    const idx = next.indexOf(key);
    const target = idx + delta;
    if (idx < 0 || target < 0 || target >= next.length) return;
    [next[idx], next[target]] = [next[target], next[idx]];
    saveSettings({ home_card_order: next });
  };

  const navGroups = useMemo(() => {
    const mods = dash?.settings.modules ?? {};
    const on = (k?: string) => !k || mods[k] !== false;
    const raw: Array<{
      label: string;
      items: Array<{ id: NavTab; text: string; icon: typeof Laptop; badge?: number; modKey?: string }>;
    }> = [
      {
        label: "Core",
        items: [
          { id: "home", text: t("nav.home"), icon: Laptop },
          { id: "notifications", text: t("nav.notifications"), icon: Bell, badge: comms?.notifications.length || undefined, modKey: "notifications" },
          { id: "calls", text: t("nav.calls"), icon: PhoneCall, modKey: "calls_sms" },
          { id: "clipboard", text: t("nav.clipboard"), icon: ClipboardCopy, modKey: "clipboard" },
        ],
      },
      {
        label: "Studio",
        items: [
          { id: "gallery", text: t("nav.gallery"), icon: ImageIcon, modKey: "gallery" },
          { id: "files", text: t("nav.files"), icon: Share2, modKey: "sharedrop" },
          { id: "dock", text: t("nav.dock"), icon: Sliders, modKey: "pc_dock" },
          { id: "mirror", text: t("nav.mirror"), icon: MonitorSmartphone, modKey: "peripherals" },
        ],
      },
      {
        label: "System",
        items: [
          { id: "health", text: t("nav.health"), icon: HeartPulse },
          { id: "settings", text: t("nav.settings"), icon: SettingsIcon },
        ],
      },
    ];
    return raw
      .map((g) => ({ ...g, items: g.items.filter((it) => on(it.modKey)) }))
      .filter((g) => g.items.length > 0);
  }, [comms?.notifications.length, dash?.settings.modules]);

  const RAIL_MODULE_LIST: Array<[string, string]> = [
    ["notifications", "Notifications"],
    ["calls_sms", "Calls & SMS"],
    ["clipboard", "Clipboard & OTP"],
    ["gallery", "Gallery"],
    ["sharedrop", "Files & ShareDrop"],
    ["pc_dock", "PC Dock & Audio"],
    ["peripherals", "Mirror & Cam"],
  ];

  return (
    <div className="m3-scaffold">
      {/* Unified Frameless Material 3 Titlebar */}
      <div className="m3-window-titlebar" data-tauri-drag-region>
        <div className="m3-titlebar-left">
          <BridgerDroidLogo size={20} />
          <span>BridgerDroid</span>
          <span className="m3-muted m3-num" style={{ fontWeight: 400, fontSize: 11 }}>
            v{dash?.app_version || "3.9.0"}
          </span>
        </div>
        <div className="m3-titlebar-controls">
          <button
            className="m3-assist-chip"
            style={{ padding: "3px 10px", fontSize: 11.5, marginRight: 4 }}
            onClick={() => setPaletteOpen(true)}
            title="Command Palette (Ctrl+K)"
          >
            <Search size={12} /> {t("common.search")} <span className="m3-kbd">Ctrl+K</span>
          </button>
          <button
            className="m3-win-btn"
            style={{ marginRight: 4 }}
            onClick={() => setShortcutsOpen(true)}
            title="Keyboard Shortcuts (?)"
          >
            <HelpCircle size={14} />
          </button>
          <button className="m3-win-btn" data-win-chrome="true" onClick={() => invoke("window_minimize")} title="Minimize">
            <Minus size={14} />
          </button>
          <button className="m3-win-btn" data-win-chrome="true" onClick={() => invoke("window_toggle_maximize")} title="Maximize">
            <Square size={11} />
          </button>
          <button className="m3-win-btn close" data-win-chrome="true" onClick={() => invoke("window_close_to_tray")} title="Hibernate to System Tray">
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Navigation Rail (auto-collapses <820px; hides disabled modules) */}
      <aside className="m3-rail" style={{ paddingTop: 10 }}>
        {navGroups.map((group) => (
          <div key={group.label}>
            <div className="m3-rail-section">{group.label}</div>
            {group.items.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  className={`m3-rail-item ${tab === item.id ? "active" : ""}`}
                  onClick={() => setTab(item.id)}
                >
                  <Icon size={17} />
                  <span>{item.text}</span>
                  {item.badge != null && <span className="m3-rail-badge m3-num">{item.badge}</span>}
                </button>
              );
            })}
          </div>
        ))}

        <button
          className="m3-rail-item"
          style={{ marginTop: 4 }}
          onClick={() => setModulesDrawerOpen(true)}
          title="Show or hide sidebar modules"
        >
          <LayoutGrid size={16} />
          <span>Modules</span>
        </button>

        {/* Bottom-left Device Pill — displays connected Android phone & acts as Multi-Device switcher */}
        <div className="m3-rail-foot" style={{ padding: 0, background: "transparent", border: "none" }}>
          <SidebarDevicePill
            deviceName={friendlyDeviceName(dash?.connection.peer_name, dash?.settings.device_friendly_names, dash?.connection.peer_device_id)}
            batteryPct={tel ? tel.battery_pct : null}
            transport={connected ? transportLabel : "OFFLINE"}
            rttMs={rtt ?? null}
            onClick={() => setTab("home")}
          />
          {(dash?.trusted_peers.length ?? 0) > 1 && (
            <div style={{ marginTop: 6 }} onClick={(e) => e.stopPropagation()}>
              <M3Select
                minWidth={100}
                value={dash?.connection.peer_device_id || dash?.trusted_peers[0]?.device_id || ""}
                onChange={(val) => {
                  const target = dash?.discovered_peers.find((p) => p.device_id === val);
                  if (target) {
                    invoke("connect_to_peer", { ip: target.ip, port: target.port, fp: target.fp, pin: null })
                      .then(() => notify("info", `Switched to ${friendlyDeviceName(target.device_name, dash?.settings.device_friendly_names, target.device_id)}`))
                      .catch((err) => notify("warn", String(err)));
                  } else {
                    notify("info", "Waiting for selected device on USB/LAN");
                  }
                }}
                options={(dash?.trusted_peers ?? []).map((p) => ({
                  value: p.device_id,
                  label: friendlyDeviceName(p.device_name, dash?.settings.device_friendly_names, p.device_id),
                }))}
              />
            </div>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <main className="m3-main-col">
        <header className="m3-topbar">
          <div>
            <div style={{ fontSize: 21, fontWeight: 700, letterSpacing: "-0.02em" }}>{TAB_META[tab].title}</div>
            <div className="m3-topbar-sub">{TAB_META[tab].subtitle}</div>
          </div>
          <div className="m3-chips" style={{ flexWrap: "wrap" }}>
            {dash?.game_mode_active && (
              <span className="m3-mini-tag warn">Game Mode</span>
            )}
            {meetingOn && (
              <span className="m3-mini-tag accent">
                <VideoOff size={11} /> Meeting Mode
              </span>
            )}
            {comms?.auto_privacy_app && (
              <span className="m3-mini-tag warn">
                <Shield size={11} /> Privacy Shield
              </span>
            )}
            <button
              className={`m3-assist-chip ${connected ? (isUsb ? "connected" : "connected-lan") : ""} ${txFlash ? "tx-flash" : ""}`}
              onClick={() => setTab("home")}
            >
              <span className="m3-status-dot" />
              {connected
                ? `${transportLabel}${rtt != null ? ` · ${rtt} ms` : ""}`
                : "Offline"}
            </button>
          </div>
        </header>

        <div className="m3-scroll">
          <div className="m3-container">
            {banner && (
              <div
                className={`m3-banner ${banner.kind === "err" ? "err" : banner.kind === "warn" ? "warn" : ""}`}
                style={{
                  borderRadius: 14,
                  padding: "10px 14px",
                  boxShadow: "0 6px 20px rgba(0,0,0,0.18)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 500 }}>
                  {banner.kind === "err" ? <AlertCircle size={15} /> : banner.kind === "warn" ? <ShieldAlert size={15} /> : <CheckCircle2 size={15} />}
                  {banner.text}
                </span>
                <button className="m3-win-btn" onClick={() => setBanner(null)} title="Dismiss"><X size={14} /></button>
              </div>
            )}

            {recentReceived && (
              <div className="m3-otp-banner">
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 12, fontWeight: 700 }}>File Received from Phone</div>
                  <div style={{ fontSize: 13.5, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {recentReceived.filename}
                  </div>
                  <div className="m3-muted m3-mono" style={{ fontSize: 11, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    Saved in {recentReceived.local_path}
                  </div>
                </div>
                <div className="m3-chips" style={{ flexShrink: 0 }}>
                  <button
                    className="m3-btn"
                    onClick={() =>
                      invoke("open_local_path", { path: recentReceived.local_path }).catch((e) => notify("warn", String(e)))
                    }
                  >
                    Open File
                  </button>
                  <button
                    className="m3-btn outlined"
                    onClick={() =>
                      invoke("show_file_in_folder", { path: recentReceived.local_path }).catch((e) => notify("warn", String(e)))
                    }
                  >
                    Show in Folder
                  </button>
                  <button className="m3-btn text" onClick={() => setRecentReceived(null)}>
                    Dismiss
                  </button>
                </div>
              </div>
            )}

            {updateInfo?.update_available && (
              <div className="m3-banner">
                <span>
                  Update available: <strong>v{updateInfo.latest_version}</strong> (installed v{updateInfo.current_version})
                </span>
                <div className="m3-chips">
                  {updateInfo.installer_url && updateInfo.checksums_url && (
                    <button
                      className="m3-btn"
                      onClick={() =>
                        invoke<string>("download_and_install_update", {
                          installerUrl: updateInfo.installer_url,
                          checksumsUrl: updateInfo.checksums_url,
                        })
                          .then((m) => notify("info", m))
                          .catch((e) => notify("err", String(e)))
                      }
                    >
                      Verify &amp; Install
                    </button>
                  )}
                  <button className="m3-btn text" onClick={() => invoke("open_external_url", { url: updateInfo.release_url })}>
                    Release Notes
                  </button>
                </div>
              </div>
            )}

            {dash?.latest_otp && (
              <div className="m3-otp-banner">
                <div>
                  <div style={{ fontSize: 12, fontWeight: 600 }}>Incoming OTP · {dash.latest_otp.sender}</div>
                  <div className="m3-otp-code m3-num">{dash.latest_otp.code}</div>
                </div>
                <div className="m3-chips">
                  <button
                    className="m3-btn"
                    onClick={() =>
                      invoke("auto_type_otp", { code: dash.latest_otp!.code })
                        .then(() => notify("info", "Auto-typed OTP"))
                        .catch((e) => notify("warn", String(e)))
                    }
                  >
                    Auto-Type (Ctrl+Shift+V)
                  </button>
                  <button className="m3-btn outlined" onClick={() => navigator.clipboard?.writeText(dash.latest_otp!.code)}>
                    Copy
                  </button>
                  <button className="m3-btn text" onClick={() => invoke("dismiss_latest_otp").then(refreshCore)}>
                    Dismiss
                  </button>
                </div>
              </div>
            )}

            {/* === TAB: HOME (ACTIVE DAILY COCKPIT) === */}
            {tab === "home" && (
              <>
                <div className={`m3-card ${connected ? "hero-connected" : "hero"}`}>
                  <div className="m3-card-head" style={{ flexWrap: "wrap" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                      <div style={{ width: 48, height: 48, borderRadius: 16, background: "rgba(255,255,255,0.12)", display: "grid", placeItems: "center" }}>
                        <Smartphone size={24} />
                      </div>
                      <div>
                        {editingName && dash?.connection.peer_device_id ? (
                          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                            <input
                              className="m3-select"
                              style={{ padding: "4px 10px", fontSize: 15, fontWeight: 600 }}
                              value={nameDraft}
                              onChange={(e) => setNameDraft(e.target.value)}
                              autoFocus
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  invoke("set_device_friendly_name", {
                                    deviceId: dash.connection.peer_device_id,
                                    name: nameDraft,
                                  }).then(() => {
                                    setEditingName(false);
                                    refreshCore();
                                  });
                                } else if (e.key === "Escape") {
                                  setEditingName(false);
                                }
                              }}
                            />
                            <button
                              className="m3-btn"
                              style={{ padding: "5px 10px", fontSize: 12 }}
                              onClick={() =>
                                invoke("set_device_friendly_name", {
                                  deviceId: dash.connection.peer_device_id,
                                  name: nameDraft,
                                }).then(() => {
                                  setEditingName(false);
                                  refreshCore();
                                })
                              }
                            >
                              Save
                            </button>
                          </div>
                        ) : (
                          <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                            <h2 style={{ margin: 0, fontSize: 20 }}>
                              {connected
                                ? friendlyDeviceName(dash?.connection.peer_name, dash?.settings.device_friendly_names, dash?.connection.peer_device_id)
                                : "Ready to Connect"}
                            </h2>
                            {connected && (
                              <button
                                className="m3-win-btn"
                                style={{ width: 24, height: 24, opacity: 0.72 }}
                                title="Rename device"
                                onClick={() => {
                                  setNameDraft(friendlyDeviceName(dash?.connection.peer_name, dash?.settings.device_friendly_names, dash?.connection.peer_device_id));
                                  setEditingName(true);
                                }}
                              >
                                <Pencil size={12} />
                              </button>
                            )}
                          </div>
                        )}
                        <div className="m3-num" style={{ opacity: 0.85, fontSize: 13, fontWeight: 450, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {connected ? (
                            <>
                              <span>{isAdbWifi ? "ADB Wi-Fi" : isUsb ? "USB Direct" : "Encrypted LAN"}</span>
                              {rtt != null && (
                                <>
                                  {" · "}
                                  <span style={{ display: "inline-block", minWidth: 48, textAlign: "center" }}>{rtt} ms</span>
                                </>
                              )}
                              {" · Live continuity active"}
                            </>
                          ) : (
                            "Scan QR code below or plug in USB with Debugging enabled."
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="m3-chips" style={{ flexWrap: "wrap", justifyContent: "flex-end" }}>
                      {connected ? (
                        <>
                          <button
                            className="m3-btn tonal"
                            onClick={() =>
                              invoke("capture_and_send_screenshot")
                                .then(() => notify("info", "Captured PC screenshot → phone"))
                                .catch((e) => notify("warn", String(e)))
                            }
                          >
                            <Camera size={14} /> PC Shot
                          </button>
                          <button
                            className={`m3-btn ${meetingOn ? "" : "tonal"}`}
                            title="Toggle Meeting Mode (Ultra-Private Toasts + DND Sync)"
                            onClick={() =>
                              invoke("set_meeting_mode", { enabled: !meetingOn })
                                .then(() => {
                                  refreshCore();
                                  notify("info", !meetingOn ? "Meeting Mode ON (Stealth + DND)" : "Meeting Mode OFF");
                                })
                                .catch((e) => notify("warn", String(e)))
                            }
                          >
                            <VideoOff size={14} /> {meetingOn ? "Meeting ON" : "Meeting"}
                          </button>
                          <button
                            className="m3-btn tonal m3-num"
                            style={{ minWidth: 96, justifyContent: "center" }}
                            disabled={pingBusy}
                            title="Send live Ping and measure round-trip latency"
                            onClick={() => {
                              if (pingBusy) return;
                              setPingBusy(true);
                              invoke<number>("test_connection_ping")
                                .then((ms) => {
                                  const txt = `Pong · ${ms} ms`;
                                  setPingLabel(txt);
                                  notify("info", `Ping reply in ${ms} ms`);
                                  if (pingTimerRef.current !== null) window.clearTimeout(pingTimerRef.current);
                                  pingTimerRef.current = window.setTimeout(() => {
                                    setPingLabel(null);
                                    pingTimerRef.current = null;
                                  }, 3500);
                                })
                                .catch((e) => notify("warn", String(e)))
                                .finally(() => setPingBusy(false));
                            }}
                          >
                            {pingBusy ? "Pinging…" : pingLabel || "Ping"}
                          </button>
                          <button
                            className={`m3-btn ${urlBeamOpen ? "" : "tonal"}`}
                            title="Beam a URL straight to your phone browser"
                            onClick={() => setUrlBeamOpen((v) => !v)}
                          >
                            <Link2 size={14} /> Beam URL
                          </button>
                          <button className="m3-btn tonal" onClick={() => invoke("find_phone", { ringStart: true, ringerMode: null })}>
                            Ring
                          </button>
                          <button className="m3-btn tonal" onClick={openScratchpad}>
                            <StickyNote size={14} /> Scratchpad
                          </button>
                          <button className="m3-btn outlined" onClick={() => setHomeCustomizeOpen(true)} title="Choose which cards appear on Home">
                            Customize
                          </button>
                          <button className="m3-btn outlined" onClick={() => setSetupDrawerOpen(true)}>
                            Device &amp; Setup
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            className="m3-btn"
                            onClick={() =>
                              invoke<PairingPayloadInfo>("generate_pairing_qr")
                                .then(setPairing)
                                .catch((e) => notify("err", String(e)))
                            }
                          >
                            <QrCode size={15} /> Show Pairing QR
                          </button>
                          <button className="m3-btn outlined" onClick={() => setHomeCustomizeOpen(true)} title="Customize Home Dashboard">
                            Customize
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {tel && (
                    <div className="m3-stat-grid">
                      <div className="m3-stat-card" style={{ background: "rgba(0,0,0,0.16)" }}>
                        <span style={{ fontSize: 11.5, opacity: 0.8 }}>Battery</span>
                        <strong className="m3-num" style={{ fontSize: 20 }}>
                          {tel.battery_pct}%{tel.is_charging ? " ⚡" : ""}
                        </strong>
                      </div>
                      <div className="m3-stat-card" style={{ background: "rgba(0,0,0,0.16)" }}>
                        <span style={{ fontSize: 11.5, opacity: 0.8 }}>Temperature</span>
                        <strong className="m3-num" style={{ fontSize: 20 }}>
                          {tel.battery_temp_c > 0 ? `${tel.battery_temp_c.toFixed(1)}°C` : "—"}
                        </strong>
                      </div>
                      <div className="m3-stat-card" style={{ background: "rgba(0,0,0,0.16)" }}>
                        <span style={{ fontSize: 11.5, opacity: 0.8 }}>Storage Free</span>
                        <strong className="m3-num" style={{ fontSize: 20 }}>
                          {tel.storage_total_bytes > 0 ? `${(tel.storage_free_bytes / 1e9).toFixed(0)} GB` : "—"}
                        </strong>
                      </div>
                      <div className="m3-stat-card" style={{ background: "rgba(0,0,0,0.16)" }}>
                        <span style={{ fontSize: 11.5, opacity: 0.8 }}>PC Memory</span>
                        <strong className="m3-num" style={{ fontSize: 20 }}>
                          {dash?.ram_mb.toFixed(0) ?? "—"} MB
                        </strong>
                      </div>
                    </div>
                  )}

                  {connected && urlBeamOpen && (
                    <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                      <input
                        autoFocus
                        className="m3-select"
                        style={{
                          flex: 1,
                          background: "color-mix(in srgb, currentColor 10%, transparent)",
                          color: "inherit",
                          borderColor: "color-mix(in srgb, currentColor 22%, transparent)",
                        }}
                        value={urlBeamDraft}
                        disabled={urlBeamBusy}
                        onChange={(e) => setUrlBeamDraft(e.target.value)}
                        placeholder="https://example.com — open immediately on phone"
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            submitBeamUrl();
                          } else if (e.key === "Escape") {
                            setUrlBeamOpen(false);
                          }
                        }}
                      />
                      <button className="m3-btn" disabled={urlBeamBusy || !urlBeamDraft.trim()} onClick={submitBeamUrl}>
                        <Send size={13} /> {urlBeamBusy ? "Opening…" : "Open"}
                      </button>
                    </div>
                  )}

                  {connected && comms?.pc_media?.title && (
                    <div className="m3-now-playing-bar">
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: 12.5, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {comms.pc_media.title}
                        </div>
                        <div style={{ fontSize: 11, opacity: 0.78, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {[comms.pc_media.artist, comms.pc_media.source_app].filter(Boolean).join(" · ") || "Now Playing on PC"}
                        </div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 0 }}>
                        <button
                          className="m3-win-btn"
                          style={{ width: 28, height: 28, color: "inherit" }}
                          title="Previous track"
                          onClick={() =>
                            invoke("control_pc_media", { action: "prev" })
                              .then(() => window.setTimeout(refreshCore, 250))
                              .catch(() => {})
                          }
                        >
                          <SkipBack size={14} />
                        </button>
                        <button
                          className="m3-win-btn"
                          style={{ width: 30, height: 30, color: "inherit", background: "color-mix(in srgb, currentColor 16%, transparent)" }}
                          title={comms.pc_media.is_playing ? "Pause" : "Play"}
                          onClick={() =>
                            invoke("control_pc_media", { action: "play_pause" })
                              .then(() => window.setTimeout(refreshCore, 250))
                              .catch(() => {})
                          }
                        >
                          {comms.pc_media.is_playing ? <Pause size={14} /> : <Play size={14} />}
                        </button>
                        <button
                          className="m3-win-btn"
                          style={{ width: 28, height: 28, color: "inherit" }}
                          title="Next track"
                          onClick={() =>
                            invoke("control_pc_media", { action: "next" })
                              .then(() => window.setTimeout(refreshCore, 250))
                              .catch(() => {})
                          }
                        >
                          <SkipForward size={14} />
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Customizable & Reorderable Home Dashboard Grid */}
                <div className="m3-bento">
                  {homeCardOrder.map((key) => {
                    if (!showHomeCard(key)) return null;
                    if (key === "drop_zone") {
                      return (
                        <div className="m3-card m3-home-span-full" key={key}>
                          <div className="m3-card-head" style={{ flexWrap: "wrap" }}>
                            <h3 className="m3-title"><Upload size={16} /> Quick File Drop Zone</h3>
                            <div className="m3-chips">
                              {queuedDropPaths.length > 0 && (
                                <>
                                  <button className="m3-btn" style={{ padding: "5px 12px", fontSize: 12 }} onClick={() => {
                                    const batch = [...queuedDropPaths];
                                    setQueuedDropPaths([]);
                                    void sendDroppedPaths(batch);
                                  }}>
                                    <Send size={13} /> Send All ({queuedDropPaths.length})
                                  </button>
                                  <button className="m3-btn text" style={{ padding: "4px 8px", fontSize: 12 }} onClick={() => setQueuedDropPaths([])}>
                                    Clear
                                  </button>
                                </>
                              )}
                              <button
                                className="m3-btn tonal"
                                style={{ padding: "5px 12px", fontSize: 12 }}
                                onClick={() =>
                                  invoke<string>("pick_and_send_file_to_phone")
                                    .then((p) => {
                                      if (p) {
                                        notify("info", "Sending file to phone…");
                                        refreshCore();
                                      }
                                    })
                                    .catch((e) => notify("warn", String(e)))
                                }
                              >
                                <FolderOpen size={13} /> Browse File
                              </button>
                            </div>
                          </div>
                          <div
                            className={`m3-drop-zone ${dragHover ? "active" : ""}`}
                            onClick={() =>
                              invoke<string>("pick_and_send_file_to_phone")
                                .then((p) => {
                                  if (p) {
                                    notify("info", "Sending file to phone…");
                                    refreshCore();
                                  }
                                })
                                .catch((e) => notify("warn", String(e)))
                            }
                          >
                            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                              <div style={{ width: 40, height: 40, borderRadius: 14, background: "var(--md-primary-container)", color: "var(--md-on-primary-container)", display: "grid", placeItems: "center", flexShrink: 0 }}>
                                <Upload size={19} />
                              </div>
                              <div>
                                <div style={{ fontWeight: 600, fontSize: 13.5 }}>
                                  {connected
                                    ? `Drag & drop files anywhere in BridgerDroid to send to ${friendlyDeviceName(dash?.connection.peer_name, dash?.settings.device_friendly_names, dash?.connection.peer_device_id)}`
                                    : "Drop files anywhere here to queue for your phone"}
                                </div>
                                <div className="m3-muted" style={{ fontSize: 12 }}>
                                  100% uncompressed direct LAN/USB transfer with SHA-256 verification.
                                </div>
                              </div>
                            </div>
                            <span className={`m3-mini-tag ${connected ? "ok" : ""}`}>
                              {connected ? "Ready to Send" : "Queue Mode"}
                            </span>
                          </div>
                          {queuedDropPaths.length > 0 && (
                            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                              {queuedDropPaths.map((qp) => (
                                <div key={qp} className="m3-row" style={{ padding: "5px 10px", borderRadius: 10, background: "var(--md-surface-high)", fontSize: 12 }}>
                                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "78%" }}>
                                    {qp.split(/[\\/]/).pop() || qp}
                                  </span>
                                  <button className="m3-win-btn close" title="Remove from queue" onClick={() => setQueuedDropPaths((prev) => prev.filter((x) => x !== qp))}>
                                    <X size={12} />
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                          {queuedDropPaths.length === 0 && recentSentTransfers.length > 0 && (
                            <div className="m3-chips" style={{ flexWrap: "wrap" }}>
                              <span className="m3-muted" style={{ fontSize: 11.5 }}>Recent sent:</span>
                              {recentSentTransfers.map((tr) => (
                                <span key={tr.transfer_id} className={`m3-mini-tag ${tr.state === "completed" ? "ok" : tr.state === "failed" ? "warn" : "accent"}`}>
                                  {tr.filename} · {tr.state}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    }
                    if (!connected) return null;
                    if (key === "ongoing_events") {
                      if (ongoingEvents.length === 0) return null;
                      return (
                        <div className="m3-card m3-home-span-full" key={key} style={{ gap: 8 }}>
                          <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", opacity: 0.72 }}>
                            Live Ongoing Events
                          </div>
                          <div className="m3-ongoing-strip">
                            {ongoingEvents.map((ev) => (
                              <div className="m3-ongoing-pill" key={ev.key}>
                                {ev.app_icon_data_url && <img src={ev.app_icon_data_url} alt="" />}
                                <div style={{ minWidth: 0 }}>
                                  <div style={{ fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                                    {ev.title || ev.app_name}
                                  </div>
                                  <div className="m3-muted" style={{ fontSize: 11, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                                    {ev.text || ev.sub_text}
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    }
                    if (key === "recent_captures") {
                      return (
                        <div className="m3-card" key={key}>
                          <div className="m3-card-head">
                            <h3 className="m3-title"><ImageIcon size={16} /> Recent Phone Captures</h3>
                            <button className="m3-btn outlined" style={{ padding: "4px 10px", fontSize: 11.5 }} onClick={() => setTab("gallery")}>
                              Open Gallery
                            </button>
                          </div>
                          {(homeGallery?.items ?? []).length === 0 ? (
                            <span className="m3-muted" style={{ fontSize: 12.5 }}>
                              {homeGallery?.total_count ? `${homeGallery.total_count} photos indexed — open Gallery to stream thumbnails.` : "Take a photo or screenshot on your phone to see it here."}
                            </span>
                          ) : (
                            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
                              {(homeGallery?.items ?? []).slice(0, 4).map((it) => (
                                <button
                                  key={it.media_id}
                                  onClick={() =>
                                    invoke("gallery_copy_or_drag", { mediaId: it.media_id })
                                      .then(() => notify("info", `Copied ${it.filename}`))
                                      .catch((e) => notify("warn", String(e)))
                                  }
                                  style={{ padding: 0, border: "1px solid var(--md-outline)", borderRadius: 12, overflow: "hidden", aspectRatio: "1/1", background: "var(--md-surface-high)", cursor: "pointer" }}
                                  title={`Click to copy ${it.filename}`}
                                >
                                  {it.thumb_data_url ? (
                                    <img src={it.thumb_data_url} alt={it.filename} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                                  ) : (
                                    <ImageIcon size={16} style={{ opacity: 0.4 }} />
                                  )}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    }
                    if (key === "latest_clipboard") {
                      return (
                        <div className="m3-card" key={key}>
                          <div className="m3-card-head">
                            <h3 className="m3-title"><ClipboardCopy size={16} /> Latest Clipboard</h3>
                            <button className="m3-btn outlined" style={{ padding: "4px 10px", fontSize: 11.5 }} onClick={() => setTab("clipboard")}>
                              History
                            </button>
                          </div>
                          {clipHistory.length === 0 ? (
                            <span className="m3-muted" style={{ fontSize: 12.5 }}>Copy anything on PC or phone — syncs instantly without pressing a button.</span>
                          ) : (
                            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                              {clipHistory.slice(0, 2).map((c) => (
                                <div key={c.id} className="m3-row" style={{ padding: "6px 10px", borderRadius: 12, background: "var(--md-surface-high)", fontSize: 12.5 }}>
                                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "75%" }}>
                                    {c.image_data_url ? "Image copied" : c.text}
                                  </span>
                                  <button className="m3-win-btn" title="Copy" onClick={() => invoke("copy_clipboard_item", { id: c.id }).then(() => notify("info", "Copied"))}>
                                    <Check size={13} />
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    }
                    if (key === "audio_output") {
                      return (
                        <div className="m3-card" key={key}>
                          <div className="m3-card-head">
                            <h3 className="m3-title"><Volume2 size={16} /> Audio Output</h3>
                            <span className="m3-muted m3-num" style={{ fontSize: 12 }}>
                              {Math.round((periph?.mixer.master_volume ?? 0.5) * 100)}%
                            </span>
                          </div>
                          <div className="m3-chips" style={{ flexWrap: "wrap" }}>
                            {(periph?.mixer.outputs ?? []).slice(0, 4).map((o) => (
                              <button
                                key={o.endpoint_id}
                                className={`m3-swatch ${o.is_default ? "active" : ""}`}
                                style={{ fontSize: 11.5 }}
                                onClick={() => invoke("set_audio_volume", { targetId: o.endpoint_id, volume: null, muted: null, setDefaultOutput: true }).then(refreshExtra)}
                              >
                                {o.name.split("(")[0].trim()}
                              </button>
                            ))}
                            {(periph?.mixer.outputs ?? []).length === 0 && (
                              <span className="m3-muted" style={{ fontSize: 12.5 }}>Open PC Dock &amp; Audio to inspect endpoints.</span>
                            )}
                          </div>
                        </div>
                      );
                    }
                    if (key === "unread_notifications") {
                      return (
                        <div className="m3-card" key={key}>
                          <div className="m3-card-head">
                            <h3 className="m3-title"><Bell size={16} /> Notifications ({comms?.notifications.length ?? 0})</h3>
                            <button className="m3-btn outlined" style={{ padding: "4px 10px", fontSize: 11.5 }} onClick={() => setTab("notifications")}>
                              Open Hub
                            </button>
                          </div>
                          {(comms?.notifications ?? []).length === 0 ? (
                            <span className="m3-muted" style={{ fontSize: 12.5 }}>All caught up — zero unread phone notifications.</span>
                          ) : (
                            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                              {(comms?.notifications ?? []).slice(0, 3).map((n) => (
                                <div key={n.key} className="m3-row" style={{ padding: "6px 10px", borderRadius: 12, background: "var(--md-surface-high)", fontSize: 12.5 }}>
                                  <div style={{ minWidth: 0 }}>
                                    <div style={{ fontWeight: 600 }}>{n.app_name}</div>
                                    <div className="m3-muted" style={{ fontSize: 11.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                      {n.title || n.text}
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    }
                    if (key === "quick_controls") {
                      return (
                        <div className="m3-card" key={key}>
                          <div className="m3-card-head">
                            <h3 className="m3-title"><Shield size={16} /> Quick Controls</h3>
                            <button className="m3-btn outlined" style={{ padding: "4px 10px", fontSize: 11.5 }} onClick={() => setTab("mirror")}>
                              Mirror &amp; Cam
                            </button>
                          </div>
                          <div className="m3-row" style={{ padding: "3px 0" }}>
                            <span style={{ fontSize: 12.5 }}>Windows Virtual Camera</span>
                            <span className={`m3-mini-tag ${periph?.vcam.session_active ? "ok" : periph?.vcam.dll_registered ? "accent" : "warn"}`}>
                              {periph?.vcam.session_active ? "LIVE" : periph?.vcam.dll_registered ? "Ready" : periph?.vcam.dll_built ? "Unregistered" : "Missing"}
                            </span>
                          </div>
                          <div className="m3-row" style={{ padding: "3px 0" }}>
                            <span style={{ fontSize: 12.5 }}>Virtual Mic Route (VB-Cable)</span>
                            <span className={`m3-mini-tag ${periph?.mic.virtual_cable_name ? "ok" : "warn"}`}>
                              {periph?.mic.virtual_cable_name ? "Detected" : "Optional"}
                            </span>
                          </div>
                          <div className="m3-row" style={{ padding: "3px 0" }}>
                            <span style={{ fontSize: 12.5 }}>Popup Privacy Mode</span>
                            <span className="m3-mini-tag accent" style={{ textTransform: "capitalize" }}>
                              {comms?.prefs.ultra_privacy_mode ? "Ultra-Private" : comms?.prefs.toast_privacy_style || "concise"}
                            </span>
                          </div>
                        </div>
                      );
                    }
                    if (key === "dock_favorites") {
                      return (
                        <div className="m3-card m3-home-span-full" key={key}>
                          <div className="m3-card-head">
                            <h3 className="m3-title"><Sliders size={16} /> PC Quick Actions</h3>
                            <button className="m3-btn outlined" style={{ padding: "4px 10px", fontSize: 11.5 }} onClick={() => setTab("dock")}>
                              Full Dock
                            </button>
                          </div>
                          <div className="m3-dock-fav-grid">
                            <button className="m3-dock-fav-btn" onClick={() => invoke("execute_power_action", { action: "lock", commandId: null }).catch((e) => notify("warn", String(e)))}>
                              <Lock size={14} /> Lock PC
                            </button>
                            <button className="m3-dock-fav-btn" onClick={() => invoke("execute_power_action", { action: "monitor_off", commandId: null }).catch((e) => notify("warn", String(e)))}>
                              <MonitorOff size={14} /> Display Off
                            </button>
                            <button className="m3-dock-fav-btn" onClick={() => invoke("execute_power_action", { action: "sleep", commandId: null }).catch((e) => notify("warn", String(e)))}>
                              <Moon size={14} /> Sleep
                            </button>
                            <button className="m3-dock-fav-btn" onClick={() => invoke("set_audio_volume", { targetId: "master", volume: null, muted: !(periph?.mixer.master_muted ?? false), setDefaultOutput: false }).then(refreshExtra).catch((e) => notify("warn", String(e)))}>
                              <VolumeX size={14} /> {periph?.mixer.master_muted ? "Unmute" : "Mute"}
                            </button>
                            <button className="m3-dock-fav-btn" onClick={() => { invoke("start_sharedrop", { port: 53318 }); setTab("files"); }}>
                              <Share2 size={14} /> ShareDrop
                            </button>
                            <button className="m3-dock-fav-btn" onClick={() => setTab("gallery")}>
                              <ImageIcon size={14} /> Gallery
                            </button>
                            <button className="m3-dock-fav-btn" onClick={() => setTab("mirror")}>
                              <MonitorSmartphone size={14} /> Mirror &amp; Cam
                            </button>
                            <button className="m3-dock-fav-btn" onClick={() => invoke("find_phone", { ringStart: true, ringerMode: null }).then(() => notify("info", "Ringing phone…")).catch((e) => notify("warn", String(e)))}>
                              <Bell size={14} /> Ring Phone
                            </button>
                          </div>
                        </div>
                      );
                    }
                    return null;
                  })}
                </div>

                {/* Pairing QR & Discovery shown inline ONLY when disconnected or manually toggled */}
                {(!connected || showPairCard || pairing) && (
                <>
                  <div className="m3-card">
                    <div className="m3-card-head">
                      <h3 className="m3-title"><Usb size={16} /> USB &amp; LAN Discovery</h3>
                      <button className="m3-btn outlined" onClick={() => invoke("probe_adb_devices").then(refreshCore)}>
                        <RefreshCw size={13} /> Refresh
                      </button>
                    </div>
                    {(dash?.discovered_peers ?? []).length === 0 && (dash?.adb_devices ?? []).length === 0 ? (
                      <span className="m3-muted" style={{ fontSize: 12.5 }}>Listening on local Wi-Fi/Ethernet and USB…</span>
                    ) : (
                      (dash?.discovered_peers ?? []).map((p) => (
                        <div className="m3-row" key={p.device_id}>
                          <div>
                            <strong><Wifi size={12} /> {friendlyDeviceName(p.device_name, dash?.settings.device_friendly_names, p.device_id)}</strong>
                            <div className="m3-muted m3-mono" style={{ fontSize: 11 }}>{p.ip}:{p.port}</div>
                          </div>
                          <button
                            className="m3-btn tonal"
                            style={{ padding: "5px 12px", fontSize: 12 }}
                            onClick={() =>
                              invoke("connect_to_peer", { ip: p.ip, port: p.port, fp: p.fp, pin: manualPin || null })
                                .then(() => notify("info", `Connected to ${p.device_name}`))
                                .catch((e) => notify("warn", String(e)))
                            }
                          >
                            Connect
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                  <div className="m3-card">
                    <div className="m3-card-head">
                      <h3 className="m3-title"><QrCode size={16} /> Pair New Phone (PIN-Verified TLS 1.3)</h3>
                      <div className="m3-chips">
                        {connected && (
                          <button className="m3-btn outlined" onClick={() => { setShowPairCard(false); setPairing(null); }}>
                            Collapse
                          </button>
                        )}
                        <button
                          className="m3-btn"
                          onClick={() =>
                            invoke<PairingPayloadInfo>("generate_pairing_qr")
                              .then(setPairing)
                              .catch((e) => notify("err", String(e)))
                          }
                        >
                          Generate QR &amp; PIN
                        </button>
                      </div>
                    </div>
                    {(pairing?.port_switched_from || dash?.port_switched_from) && (
                      <div className="m3-banner warn" style={{ margin: 0, fontSize: 12.5 }}>
                        <span>
                          Port <strong>{pairing?.port_switched_from ?? dash?.port_switched_from}</strong> was occupied (e.g. LocalSend or Motorola Smart Connect) — BridgerDroid auto-switched to port <strong>{pairing?.port ?? dash?.listen_port}</strong>. Scan the fresh QR or use the port shown below.
                        </span>
                      </div>
                    )}
                    {pairing && (
                      <div className="m3-qr-layout">
                        <div className="m3-qr-frame" dangerouslySetInnerHTML={{ __html: pairing.qr_svg }} />
                        <div>
                          <div className="m3-muted">6-digit Pairing PIN</div>
                          <div className="m3-pin-pill">{pairing.pin}</div>
                          <div className="m3-muted m3-mono">{pairing.ips.join(", ")}:{pairing.port}</div>
                          <div className="m3-muted" style={{ fontSize: 11.5, marginTop: 6, maxWidth: 280 }}>
                            Camera struggling on Motorola/Redmi? Use &quot;Scan Image&quot; or &quot;Paste Link&quot; inside the Android QR dialog, or type the PIN above.
                          </div>
                        </div>
                      </div>
                    )}
                    <div className="m3-fields-row">
                      <div className="m3-field">
                        <label>Manual IP / Tailscale</label>
                        <input value={manualIp} onChange={(e) => setManualIp(e.target.value)} placeholder="192.168.1.x" />
                      </div>
                      <div className="m3-field" style={{ maxWidth: 100 }}>
                        <label>Port</label>
                        <input value={manualPort} onChange={(e) => setManualPort(e.target.value)} />
                      </div>
                      <div className="m3-field" style={{ maxWidth: 130 }}>
                        <label>PIN</label>
                        <input value={manualPin} onChange={(e) => setManualPin(e.target.value)} placeholder="6 digits" />
                      </div>
                      <button
                        className="m3-btn"
                        style={{ alignSelf: "flex-end" }}
                        disabled={!manualIp.trim()}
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
              </>
            )}

            {tab === "notifications" && (
              <NotificationsView
                notify={notify}
                peerCaps={dash?.peer_capabilities}
                adbAttached={dash?.adb_attached}
              />
            )}
            {tab === "calls" && (
              <CallsSmsView
                notify={notify}
                peerCaps={dash?.peer_capabilities}
              />
            )}

            {/* === TAB: CLIPBOARD & OTP === */}
            {tab === "clipboard" && (
              <>
                <div className="m3-card">
                  <div className="m3-card-head" style={{ flexWrap: "wrap", gap: 8 }}>
                    <h2 className="m3-title"><ClipboardCopy size={17} /> Zero-Button Two-Way Clipboard</h2>
                    <div className="m3-chips" style={{ flexWrap: "wrap" }}>
                      <span
                        className={`m3-mini-tag ${connected ? "ok" : ""}`}
                        title="Event-driven Win32 WM_CLIPBOARDUPDATE (0% idle CPU)"
                      >
                        {connected ? "Auto-Sync · Instant" : "PC Watcher · Offline"}
                      </span>
                      <button
                        className="m3-btn tonal"
                        title="Type next item from Paste Stack (Ctrl+Alt+V)"
                        onClick={() =>
                          invoke("paste_stack_next")
                            .then(() => notify("info", "Typed next Paste Stack item"))
                            .catch((e) => notify("warn", String(e)))
                        }
                      >
                        <Layers size={14} /> Paste Stack
                      </button>
                      <button className="m3-btn danger" onClick={() => invoke("clear_clipboard_unpinned").then(refreshExtra)}>
                        Clear Unpinned
                      </button>
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <input
                      className="m3-select"
                      placeholder="Send text to phone clipboard…"
                      value={clipDraft}
                      onChange={(e) => setClipDraft(e.target.value)}
                    />
                    <M3ToggleChip checked={clipSensitive} onChange={setClipSensitive} label="Sensitive" />
                    <button
                      className="m3-btn"
                      disabled={!clipDraft.trim()}
                      onClick={() =>
                        invoke("push_clipboard_text", { text: clipDraft, sensitive: clipSensitive })
                          .then(() => {
                            setClipDraft("");
                            refreshExtra();
                          })
                          .catch((e) => notify("warn", String(e)))
                      }
                    >
                      <Send size={14} /> Push
                    </button>
                  </div>
                  <div className="m3-fields-row">
                    <div className="m3-field" style={{ maxWidth: 220 }}>
                      <label>Normal History Retention</label>
                      <M3Select
                        value={dash?.settings.clipboard_history_retention_sec ?? 0}
                        onChange={(v) => saveSettings({ clipboard_history_retention_sec: Number(v) })}
                        options={[
                          { value: 0, label: "Never auto-delete" },
                          { value: 3600, label: "1 hour" },
                          { value: 86400, label: "24 hours" },
                          { value: 604800, label: "7 days" },
                        ]}
                      />
                    </div>
                    <div className="m3-field" style={{ maxWidth: 220 }}>
                      <label>Sensitive / OTP Expiry</label>
                      <M3Select
                        value={dash?.settings.clipboard_sensitive_expiry_sec ?? 60}
                        onChange={(v) => saveSettings({ clipboard_sensitive_expiry_sec: Number(v) })}
                        options={[
                          { value: 30, label: "30 seconds" },
                          { value: 60, label: "60 seconds" },
                          { value: 300, label: "5 minutes" },
                          { value: 0, label: "Never auto-delete" },
                        ]}
                      />
                    </div>
                  </div>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {clipHistory.length === 0 ? (
                    <div className="m3-card tonal" style={{ textAlign: "center", padding: 28 }}>
                      <span className="m3-muted">Copy text or images on PC or Android — syncs instantly without pressing any button.</span>
                    </div>
                  ) : (
                    clipHistory.map((item) => {
                      const chips = item.kind === "text" ? detectClipChips(item.text) : [];
                      return (
                        <div key={item.id} className="m3-card tonal" style={{ padding: "12px 16px", gap: 8 }}>
                          <div className="m3-row" style={{ padding: 0, alignItems: "flex-start" }}>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div className="m3-chips" style={{ marginBottom: 4 }}>
                                <span className={`m3-mini-tag ${item.source === "phone" ? "accent" : ""}`}>
                                  {item.source === "phone" ? "Phone" : "PC"}
                                </span>
                                {item.is_sensitive && <span className="m3-mini-tag warn">Sensitive</span>}
                                {item.pinned && <span className="m3-mini-tag ok">Pinned</span>}
                              </div>
                              {item.image_data_url ? (
                                <img src={item.image_data_url} alt={item.text} className="m3-clip-thumb" />
                              ) : (
                                <div style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", fontSize: 13 }}>{item.text}</div>
                              )}
                              {chips.length > 0 && (
                                <div className="m3-chips" style={{ marginTop: 8, flexWrap: "wrap" }}>
                                  {chips.map((ch) => (
                                    <button
                                      key={ch.id}
                                      className="m3-smart-chip"
                                      onClick={() => {
                                        if (ch.kind === "url") {
                                          invoke("send_url_to_phone", { url: ch.value }).then(() => notify("info", "Opened URL on phone"));
                                        } else {
                                          navigator.clipboard?.writeText(ch.value);
                                          notify("info", `Copied ${ch.label}`);
                                        }
                                      }}
                                    >
                                      {ch.kind === "hex" && <span className="m3-color-dot" style={{ background: ch.value }} />}
                                      {ch.label}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                            <div style={{ display: "flex", gap: 3 }}>
                              <button className="m3-win-btn" title="Copy to Windows" onClick={() => invoke("copy_clipboard_item", { id: item.id }).then(() => notify("info", "Copied"))}>
                                <Check size={14} />
                              </button>
                              <button className="m3-win-btn" title="Pin" onClick={() => invoke("toggle_clipboard_pin", { id: item.id }).then(refreshExtra)}>
                                <Pin size={14} />
                              </button>
                              <button
                                className="m3-win-btn close"
                                title="Delete"
                                onClick={() =>
                                  invoke<ClipboardHistoryItem | null>("delete_clipboard_item", { id: item.id }).then((removed) => {
                                    refreshExtra();
                                    if (removed) {
                                      notifyUndo("Deleted clipboard item", () => {
                                        invoke("restore_clipboard_item", { item: removed }).then(refreshExtra);
                                      });
                                    }
                                  })
                                }
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            )}

            {tab === "gallery" && (
              <GalleryView
                notify={notify}
                askSavePath={dash?.settings.gallery_ask_save_path ?? false}
                onToggleAskSavePath={(v) => saveSettings({ gallery_ask_save_path: v })}
              />
            )}
            {tab === "files" && (
              <FilesShareDropView
                notify={notify}
                downloadDir={dash?.download_dir ?? ""}
                watchedFolder={dash?.settings.watched_folder ?? ""}
                onSaveWatchedFolder={(dir) => saveSettings({ watched_folder: dir })}
                onChangeDownloadDir={(dir) =>
                  invoke("set_download_dir", { path: dir })
                    .then(() => {
                      refreshCore();
                      notify("info", `Download folder -> ${dir}`);
                    })
                    .catch((e) => notify("err", String(e)))
                }
              />
            )}
            {tab === "dock" && <DockAudioView notify={notify} />}
            {tab === "mirror" && (
              <MirrorPeripheralsView
                notify={notify}
                multiControlActive={dash?.multi_control_active ?? false}
                onToggleMultiControl={toggleMultiControl}
                transport={connected ? transportLabel : undefined}
                rttMs={rtt}
                peerCaps={dash?.peer_capabilities}
                adbAttached={dash?.adb_attached}
                onOpenSetup={() => setWizardOpen(true)}
              />
            )}

            {/* === TAB: HEALTH & LOGS === */}
            {tab === "health" && (
              <>
                <div className="m3-bento">
                  <div className="m3-card">
                    <h2 className="m3-title"><HeartPulse size={17} /> Connectivity &amp; Firewall</h2>
                    <div className="m3-row">
                      <span>Windows Firewall (Private LAN)</span>
                      <span className={`m3-mini-tag ${dash?.firewall.private_rule_present ? "ok" : "warn"}`}>
                        {dash?.firewall.private_rule_present ? "Configured" : "Needs Rule"}
                      </span>
                    </div>
                    <div className="m3-chips" style={{ flexWrap: "wrap" }}>
                      <button
                        className="m3-btn tonal"
                        onClick={() =>
                          invoke<string>("configure_firewall")
                            .then((m) => {
                              refreshCore();
                              notify("info", m);
                            })
                            .catch((e) => notify("warn", String(e)))
                        }
                      >
                        Fix Firewall
                      </button>
                      <button
                        className="m3-btn outlined"
                        onClick={() =>
                          invoke<number>("test_connection_ping")
                            .then((ms) => notify("info", `Live ping RTT: ${ms} ms`))
                            .catch((e) => notify("warn", String(e)))
                        }
                      >
                        <Activity size={14} /> Ping
                      </button>
                      <button
                        className="m3-btn"
                        onClick={() =>
                          invoke<string[]>("boost_android_permissions", { serial: null })
                            .then((res) => notify("info", `ADB Booster: ${res.join(" · ")}`))
                            .catch((e) => notify("warn", String(e)))
                        }
                      >
                        1-Click ADB Permission Booster
                      </button>
                    </div>
                    <span className="m3-muted" style={{ fontSize: 12 }}>
                      Grants READ_LOGS, SYSTEM_ALERT_WINDOW, READ_CLIPBOARD &amp; Doze exemption over USB for zero-button background clipboard sync.
                    </span>
                  </div>
                  <div className="m3-card">
                    <h2 className="m3-title">Live Memory &amp; Trusted Identity</h2>
                    <div className="m3-row"><span>Working Set RAM</span><strong className="m3-num">{dash?.ram_mb.toFixed(1)} MB</strong></div>
                    <div className="m3-row"><span>Listen Port</span><span className="m3-mono">{dash?.listen_port}</span></div>
                    <div className="m3-row"><span>ECDSA SPKI</span><span className="m3-mono">{dash?.spki_sha256.slice(0, 20)}…</span></div>
                  </div>
                </div>
                <div className="m3-card">
                  <div className="m3-card-head" style={{ flexWrap: "wrap" }}>
                    <h2 className="m3-title"><Sparkles size={17} /> 2-Second System Self-Test</h2>
                    <div className="m3-chips" style={{ flexWrap: "wrap" }}>
                      <button
                        className="m3-btn"
                        disabled={runningSelfTest}
                        onClick={() => {
                          setRunningSelfTest(true);
                          invoke<{ checks: Array<{ name: string; ok: boolean; detail: string }>; redacted_report: string }>("run_system_self_test")
                            .then((res) => setSelfTest(res))
                            .catch((e) => notify("warn", String(e)))
                            .finally(() => setRunningSelfTest(false));
                        }}
                      >
                        <Activity size={14} /> {runningSelfTest ? "Testing…" : "Run Self-Test"}
                      </button>
                      {selfTest && (
                        <button
                          className="m3-btn outlined"
                          onClick={() => {
                            navigator.clipboard?.writeText(selfTest.redacted_report);
                            notify("info", "Copied redacted diagnostic report!");
                          }}
                        >
                          Copy Redacted Report
                        </button>
                      )}
                      <button
                        className="m3-btn tonal"
                        onClick={() => {
                          setFbCat("bug");
                          setFbDiag(true);
                          setFeedbackOpen(true);
                        }}
                      >
                        <Send size={13} /> Send Report to BridgerBase
                      </button>
                      <button
                        className="m3-btn outlined"
                        onClick={() =>
                          invoke("open_external_url", { url: "https://bridgerbase.sensegamein.workers.dev" })
                        }
                      >
                        <Globe size={13} /> Community &amp; Help
                      </button>
                    </div>
                  </div>
                  {selfTest && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      {selfTest.checks.map((c) => (
                        <div className="m3-row" key={c.name} style={{ padding: "4px 0" }}>
                          <span style={{ fontSize: 12.5 }}>{c.name}</span>
                          <span className={`m3-mini-tag ${c.ok ? "ok" : "warn"}`}>{c.detail}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="m3-card">
                  <div className="m3-card-head">
                    <h2 className="m3-title">Live Diagnostic Logs ({logs.length})</h2>
                    <button className="m3-btn text" onClick={() => invoke("clear_diagnostics_logs").then(refreshExtra)}>
                      Clear Logs
                    </button>
                  </div>
                  <div className="m3-log-list">
                    {logs.slice().reverse().map((l) => (
                      <div key={l.id} className={`m3-log-item ${l.level}`}>
                        [{l.timestamp}] [{l.level}] [{l.component}] {l.message}
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}

            {/* === TAB: SETTINGS (Balanced 2-Column Grid) === */}
            {tab === "settings" && dash && (
              <div className="m3-bento" style={{ alignItems: "start" }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                  <div className="m3-card">
                    <h2 className="m3-title"><Palette size={17} /> Appearance &amp; Material You</h2>
                    <div className="m3-chips" style={{ flexWrap: "wrap" }}>
                      {(["system", "light", "dark", "amoled"] as const).map((mode) => (
                        <button
                          key={mode}
                          className={`m3-swatch ${dash.settings.theme === mode ? "active" : ""}`}
                          onClick={() => saveSettings({ theme: mode })}
                          style={{ textTransform: "capitalize" }}
                        >
                          {mode === "amoled" ? "AMOLED Black" : mode}
                        </button>
                      ))}
                    </div>
                    <div className="m3-row">
                      <span>Sync accent color from Phone Wallpaper</span>
                      <M3Switch
                        checked={dash.settings.wallpaper_accent_sync}
                        onChange={(v) => saveSettings({ wallpaper_accent_sync: v })}
                      />
                    </div>
                    <div className="m3-swatch-row">
                      {ACCENT_PRESETS.map((p) => (
                        <button
                          key={p.id}
                          className={`m3-swatch ${dash.settings.accent_seed === p.id ? "active" : ""}`}
                          onClick={() => saveSettings({ accent_seed: p.id })}
                        >
                          <span
                            className="m3-swatch-dot"
                            style={{ background: p.id === "system" ? (dash.system_accent_hex || p.hex) : p.hex }}
                          />
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="m3-card">
                    <h2 className="m3-title"><Shield size={17} /> Connection &amp; Background</h2>
                    <SettingToggleRow
                      title="Start silently in tray on Windows login"
                      subtitle="Auto-launches quietly with zero taskbar clutter after a PC restart."
                      checked={dash.settings.launch_on_startup}
                      onChange={(v) => saveSettings({ launch_on_startup: v })}
                    />
                    <SettingToggleRow
                      title="Hibernate WebView on close"
                      subtitle="Destroys the UI renderer when minimized to stay under ~30 MB idle RAM."
                      checked={dash.settings.tray_hibernation}
                      onChange={(v) => saveSettings({ tray_hibernation: v })}
                    />
                    <SettingToggleRow
                      title="Connected / Disconnected alerts"
                      subtitle="Shows a one-shot toast whenever your phone links or drops."
                      checked={dash.settings.connection_alerts_enabled}
                      onChange={(v) => saveSettings({ connection_alerts_enabled: v })}
                    />
                    <div style={{ borderTop: "1px solid var(--outline-subtle)", marginTop: 4, paddingTop: 4 }}>
                      <SettingToggleRow
                        icon={<Globe size={15} />}
                        title="Tailscale / WireGuard Remote"
                        subtitle="Pin a VPN IP so file drops, pings & wake work away from home Wi-Fi."
                        checked={dash.settings.remote_mode_enabled}
                        onChange={(v) => saveSettings({ remote_mode_enabled: v })}
                      />
                    </div>
                    {dash.settings.remote_mode_enabled && (
                      <div className="m3-fields-row">
                        <div className="m3-field">
                          <label>Remote Phone IP</label>
                          <input value={remoteIpDraft} onChange={(e) => setRemoteIpDraft(e.target.value)} placeholder="100.x.y.z" />
                        </div>
                        <button className="m3-btn tonal" style={{ alignSelf: "flex-end" }} onClick={() => saveSettings({ remote_peer_ip: remoteIpDraft.trim() })}>
                          Save IP
                        </button>
                        <button
                          className="m3-btn"
                          style={{ alignSelf: "flex-end" }}
                          disabled={!remoteIpDraft.trim()}
                          onClick={() =>
                            invoke("connect_to_peer", { ip: remoteIpDraft.trim(), port: dash.listen_port, fp: null, pin: null })
                              .then(() => notify("info", "Connected via Remote IP!"))
                              .catch((e) => notify("warn", String(e)))
                          }
                        >
                          Connect
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="m3-card">
                    <h2 className="m3-title">Updates, Privacy &amp; Credits</h2>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 4 }}>
                      <div style={{ display: "inline-flex", alignItems: "center", width: "fit-content", padding: "3px 10px", borderRadius: 999, background: "var(--md-surface-high)", border: "1px solid var(--md-outline-variant)", fontSize: 11.5, fontWeight: 600, letterSpacing: "0.02em" }}>
                        Made in India
                      </div>
                      <span className="m3-mini-tag accent m3-num" style={{ fontSize: 11.5 }}>
                        v{dash.app_version || "3.8.2"}
                      </span>
                    </div>
                    <div className="m3-muted" style={{ fontSize: 12.5, lineHeight: 1.5 }}>
                      Built by <strong>Shreyansh Mishra</strong> · MIT Open Source · Zero IP Tracking ·{" "}
                      <a
                        href="mailto:sensegamein@gmail.com"
                        onClick={(e) => {
                          e.preventDefault();
                          invoke("open_external_url", { url: "mailto:sensegamein@gmail.com?subject=BridgerDroid%20Feedback" });
                        }}
                        style={{ display: "inline-flex", alignItems: "center", gap: 4, verticalAlign: "bottom", color: "var(--md-primary)", textDecoration: "none", fontWeight: 500 }}
                      >
                        <Mail size={12} /> sensegamein@gmail.com
                      </a>
                    </div>
                    <SettingToggleRow
                      title="Automatic update check"
                      subtitle="Checks GitHub Releases via BridgerBase once daily for newer verified builds."
                      checked={dash.settings.auto_update_check}
                      onChange={(v) => { saveSettings({ auto_update_check: v }); setPreviewUrl(null); }}
                    />
                    <SettingToggleRow
                      title="Anonymous daily count"
                      subtitle="Sends app version & platform once per day (zero IP, zero device ID — disclosed in PRIVACY.md)."
                      checked={dash.settings.telemetry_checkin_enabled}
                      onChange={(v) => { saveSettings({ telemetry_checkin_enabled: v }); setPreviewUrl(null); }}
                    />
                    <div className="m3-chips" style={{ flexWrap: "wrap" }}>
                      <button className="m3-btn outlined" onClick={() => setWizardOpen(true)}>
                        <Sparkles size={14} /> Setup Wizard
                      </button>
                      <button
                        className="m3-btn tonal"
                        disabled={checkingUpdate}
                        onClick={() => {
                          setCheckingUpdate(true);
                          invoke<UpdateCheckResult>("check_for_updates", { force: true })
                            .then((res) => {
                              setUpdateInfo(res);
                              notify(
                                res.error ? "warn" : "info",
                                res.error
                                  ? res.error
                                  : res.update_available
                                  ? `Update v${res.latest_version} available!`
                                  : `You're on the latest version (v${res.current_version})`
                              );
                            })
                            .finally(() => setCheckingUpdate(false));
                        }}
                      >
                        <RefreshCw size={14} /> Check Updates
                      </button>
                      <button
                        className="m3-btn tonal"
                        onClick={() =>
                          invoke("open_external_url", { url: "https://bridgerbase.sensegamein.workers.dev" })
                        }
                      >
                        <Globe size={14} /> BridgerBase
                      </button>
                      <button className="m3-btn outlined" onClick={() => setFeedbackOpen(true)}>
                        <Send size={14} /> Quick Feedback
                      </button>
                      <button
                        className="m3-btn tonal"
                        title="Export Settings, Dock decks, Notification rules & Scratchpad (excludes TLS keys)"
                        onClick={() =>
                          invoke<string>("export_profile_file")
                            .then((f) => f && notify("info", `Exported .bprofile → ${f}`))
                            .catch((e) => notify("err", String(e)))
                        }
                      >
                        Export .bprofile
                      </button>
                      <button
                        className="m3-btn outlined"
                        title="Restore Settings, Dock decks, Notification rules & Scratchpad from a .bprofile archive"
                        onClick={() =>
                          invoke<string>("import_profile_file")
                            .then((f) => {
                              if (f) {
                                refreshCore();
                                notify("info", `Imported .bprofile ← ${f}`);
                              }
                            })
                            .catch((e) => notify("err", String(e)))
                        }
                      >
                        Import .bprofile
                      </button>
                      <button
                        className="m3-btn outlined"
                        onClick={() =>
                          invoke<string>("export_settings_json").then((json) => {
                            navigator.clipboard?.writeText(json);
                            notify("info", "Exported settings JSON to clipboard");
                          })
                        }
                      >
                        Export JSON
                      </button>
                      <button className="m3-btn danger" onClick={() => invoke("reset_settings").then(() => { refreshCore(); notify("info", "Reset to defaults"); })}>
                        Reset
                      </button>
                    </div>
                    <div className="m3-chips" style={{ flexWrap: "wrap", marginTop: 2 }}>
                      <button
                        className="m3-btn text"
                        onClick={() =>
                          previewUrl
                            ? setPreviewUrl(null)
                            : invoke<string>("get_update_check_preview_url").then(setPreviewUrl)
                        }
                      >
                        {previewUrl ? "Hide Exact Request" : "Inspect Exact Request"}
                      </button>
                      <button
                        className="m3-btn text"
                        onClick={() =>
                          invoke("open_external_url", {
                            url: "https://github.com/SenseGamein1/BridgerDroid/blob/main/PRIVACY.md",
                          })
                        }
                      >
                        PRIVACY.md
                      </button>
                    </div>
                    {previewUrl && (
                      <div className="m3-mono" style={{ fontSize: 11, padding: "8px 10px", borderRadius: 10, background: "var(--md-surface-high)", wordBreak: "break-all" }}>
                        GET {previewUrl}
                      </div>
                    )}
                  </div>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                  <div className="m3-card">
                    <h2 className="m3-title"><ClipboardCopy size={17} /> Productivity, Gallery &amp; Clipboard</h2>
                    <SettingToggleRow
                      title="Reverse PC Screenshot hotkey (Ctrl+Alt+S)"
                      subtitle="Captures your Windows screen and beams the PNG straight to your phone."
                      checked={dash.settings.reverse_screenshot_enabled}
                      onChange={(v) => saveSettings({ reverse_screenshot_enabled: v })}
                    />
                    <SettingToggleRow
                      title="Paste Stack hotkey (Ctrl+Alt+V)"
                      subtitle="Types through recent clipboard entries sequentially with one shortcut."
                      checked={dash.settings.paste_stack_enabled}
                      onChange={(v) => saveSettings({ paste_stack_enabled: v })}
                    />
                    <SettingToggleRow
                      title="Auto-convert Gallery WebP → PNG on save"
                      subtitle="Keeps originals uncompressed by default; turn on for legacy editors."
                      checked={dash.settings.convert_heic_webp}
                      onChange={(v) => saveSettings({ convert_heic_webp: v })}
                    />
                    <SettingToggleRow
                      title="Ask where to save before downloading photos"
                      subtitle="Opens a folder picker instead of saving directly to your default directory."
                      checked={dash.settings.gallery_ask_save_path}
                      onChange={(v) => saveSettings({ gallery_ask_save_path: v })}
                    />
                    <div style={{ borderTop: "1px solid var(--outline-subtle)", marginTop: 6, paddingTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
                      <strong style={{ fontSize: 13 }}>File Sharing &amp; Network Port Controls</strong>
                      <SettingToggleRow
                        title="Auto-accept files from trusted phone"
                        subtitle="Turn off to require manual Accept / Decline for every incoming transfer."
                        checked={dash.settings.file_auto_accept_trusted ?? true}
                        onChange={(v) => saveSettings({ file_auto_accept_trusted: v })}
                      />
                      <SettingToggleRow
                        title="Reveal received files in folder automatically"
                        subtitle="Opens Explorer highlighting the downloaded file right after SHA-256 verification."
                        checked={dash.settings.file_open_folder_on_receive ?? false}
                        onChange={(v) => saveSettings({ file_open_folder_on_receive: v })}
                      />
                      <SettingToggleRow
                        title="Route ShareDrop uploads to Pending/ folder"
                        subtitle="Keeps guest browser uploads separate until you inspect them."
                        checked={dash.settings.sharedrop_require_approval ?? false}
                        onChange={(v) => saveSettings({ sharedrop_require_approval: v })}
                      />
                      <div className="m3-fields-row" style={{ alignItems: "flex-end" }}>
                        <div className="m3-field">
                          <label>Max Clipboard Image (MB)</label>
                          <M3Select
                            value={dash.settings.clipboard_max_image_mb ?? 5}
                            onChange={(v) => saveSettings({ clipboard_max_image_mb: Number(v) })}
                            options={[
                              { value: 2, label: "2 MB (Fast)" },
                              { value: 5, label: "5 MB (Balanced)" },
                              { value: 10, label: "10 MB" },
                              { value: 20, label: "20 MB (High-res)" },
                            ]}
                          />
                        </div>
                        <div className="m3-field" style={{ maxWidth: 145 }}>
                          <label>Preferred Port</label>
                          <input
                            value={portDraft}
                            onChange={(e) => setPortDraft(e.target.value.replace(/[^0-9]/g, ""))}
                            placeholder="53317"
                          />
                        </div>
                        <button
                          className="m3-btn tonal"
                          onClick={() => {
                            const p = Math.min(65535, Math.max(1024, Number(portDraft) || 53317));
                            setPortDraft(String(p));
                            saveSettings({ listen_port: p });
                            notify("info", `Saved port ${p} — restart BridgerDroid to rebind listener.`);
                          }}
                        >
                          Save Port
                        </button>
                      </div>
                      <span className="m3-muted m3-mono" style={{ fontSize: 11 }}>
                        Active port: {dash.listen_port}
                        {dash.port_switched_from ? ` (auto-switched from ${dash.port_switched_from})` : ""}
                      </span>
                    </div>
                  </div>

                  <div className="m3-card">
                    <h2 className="m3-title"><SettingsIcon size={17} /> Automation, Focus &amp; Safety</h2>
                    <SettingToggleRow
                      title="Auto Game Mode (Polling Saver)"
                      subtitle="Reduces background polling while a fullscreen game runs. Control fullscreen popup hiding in Notifications → Rules."
                      checked={dash.settings.game_mode_auto}
                      onChange={(v) => saveSettings({ game_mode_auto: v })}
                    />
                    <SettingToggleRow
                      title="Auto-Privacy Shield (OBS / Zoom / Teams)"
                      subtitle="Automatically hides sensitive toast content during screen shares or calls."
                      checked={dash.settings.auto_privacy_shield}
                      onChange={(v) => saveSettings({ auto_privacy_shield: v })}
                    />
                    <SettingToggleRow
                      title="Wireless Headset echo guard"
                      subtitle="Enables pure-Rust RNNoise and safe gain cap when PC audio & mic run together."
                      checked={dash.settings.wireless_headset_echo_guard}
                      onChange={(v) => saveSettings({ wireless_headset_echo_guard: v })}
                    />
                    <SettingToggleRow
                      title="Edge-Slide Multi Control handoff"
                      subtitle="Slides mouse & keyboard onto your phone when hitting the chosen screen edge."
                      checked={dash.settings.multi_control_edge_handoff}
                      onChange={(v) => saveSettings({ multi_control_edge_handoff: v })}
                    />
                    <SettingToggleRow
                      title="Walk-Away Auto-Lock on disconnect"
                      subtitle="Locks Windows automatically if your phone stays disconnected for 30+ seconds."
                      checked={dash.settings.auto_lock_enabled}
                      onChange={(v) => saveSettings({ auto_lock_enabled: v })}
                    />
                    <div className="m3-fields-row" style={{ marginTop: 6 }}>
                    <div className="m3-field">
                      <label>Battery Guardian Limit</label>
                      <M3Select
                        value={dash.settings.battery_limit_alert_pct}
                        onChange={(v) => saveSettings({ battery_limit_alert_pct: Number(v) })}
                        options={[
                          { value: 0, label: "Off" },
                          { value: 80, label: "80%" },
                          { value: 85, label: "85% (Recommended)" },
                          { value: 90, label: "90%" },
                        ]}
                      />
                    </div>
                    <div className="m3-field">
                      <label>Edge-Slide Side (Multi-Monitor)</label>
                      <M3Select
                        value={dash.settings.multi_control_edge_side}
                        onChange={(v) => saveSettings({ multi_control_edge_side: String(v) })}
                        options={[
                          { value: "right", label: "Right Edge" },
                          { value: "left", label: "Left Edge" },
                          { value: "top", label: "Top Edge" },
                          { value: "bottom", label: "Bottom Edge" },
                        ]}
                      />
                    </div>
                  </div>
                </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Whisper Pill overlay */}
      {comms?.whisper_pill && (
        <div className="m3-whisper-pill" style={{ maxWidth: comms.whisper_pill.width_px }}>
          {comms.whisper_pill.icon_data_url && <img src={comms.whisper_pill.icon_data_url} alt="" />}
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 12 }}>{comms.whisper_pill.title}</div>
            <div className="m3-muted" style={{ fontSize: 11.5 }}>{comms.whisper_pill.body}</div>
          </div>
        </div>
      )}

      {/* Undo Snackbar */}
      {undoToast && (
        <div className="m3-snackbar">
          <span>{undoToast.text}</span>
          <button
            className="m3-btn text"
            onClick={() => {
              undoToast.undo();
              setUndoToast(null);
            }}
          >
            <Undo2 size={14} /> Undo
          </button>
        </div>
      )}

      {/* Active Edge-Slide Multi Control Indicator */}
      {dash?.settings.multi_control_edge_handoff && connected && (
        <div
          className={`m3-edge-indicator edge-${dash.settings.multi_control_edge_side || "right"} ${dash.multi_control_active || edgeActive ? "active" : ""}`}
          title={`Edge-Slide Multi Control armed on ${dash.settings.multi_control_edge_side || "right"} edge (Ctrl+Alt+P to toggle)`}
          onClick={toggleMultiControl}
        />
      )}

      {/* Global Drag & Drop Overlay */}
      {dragHover && (
        <div className="m3-drop-overlay">
          <div className="m3-drop-overlay-icon">
            <Upload size={32} />
          </div>
          <div style={{ fontSize: 21, fontWeight: 700, letterSpacing: "-0.02em" }}>
            {connected
              ? `Drop ${dragCount > 1 ? `${dragCount} files` : "file"} to beam to ${friendlyDeviceName(dash?.connection.peer_name, dash?.settings.device_friendly_names, dash?.connection.peer_device_id)}`
              : `Drop ${dragCount > 1 ? `${dragCount} files` : "file"} to queue for phone`}
          </div>
          <div className="m3-muted" style={{ fontSize: 13.5 }}>
            {connected
              ? `Direct encrypted LAN/USB handoff · 100% uncompressed${dash?.settings.multi_control_edge_handoff ? ` · ${dash.settings.multi_control_edge_side.toUpperCase()} edge armed` : ""}`
              : "Ready to send with 1 click once your phone reconnects"}
          </div>
        </div>
      )}

      {/* Customize Home Cards Drawer */}
      {homeCustomizeOpen && dash && (
        <div className="m3-drawer-backdrop" onClick={() => setHomeCustomizeOpen(false)}>
          <div className="m3-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="m3-card-head">
              <div>
                <h2 className="m3-title">Customize Home Dashboard</h2>
                <span className="m3-muted" style={{ fontSize: 12 }}>Show, hide, and reorder cards on your Home screen.</span>
              </div>
              <button className="m3-win-btn" onClick={() => setHomeCustomizeOpen(false)}><X size={16} /></button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {homeCardOrder.map((key, idx) => {
                const meta = HOME_CARD_OPTIONS.find(([k]) => k === key);
                if (!meta) return null;
                const [, label, desc] = meta;
                const enabled = dash.settings.home_cards?.[key] !== false;
                return (
                  <div key={key} className="m3-row" style={{ padding: "8px 12px", borderRadius: 12, background: "var(--md-surface-high)", gap: 8 }}>
                    <div style={{ flex: 1, minWidth: 0, paddingRight: 6 }}>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{label}</div>
                      <div className="m3-muted" style={{ fontSize: 11.5 }}>{desc}</div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 2, flexShrink: 0 }}>
                      <button
                        className="m3-win-btn"
                        disabled={idx === 0}
                        title="Move up"
                        onClick={() => moveHomeCard(key, -1)}
                      >
                        <ArrowUp size={13} />
                      </button>
                      <button
                        className="m3-win-btn"
                        disabled={idx === homeCardOrder.length - 1}
                        title="Move down"
                        onClick={() => moveHomeCard(key, 1)}
                      >
                        <ArrowDown size={13} />
                      </button>
                      <M3Switch
                        checked={enabled}
                        label={label}
                        onChange={() =>
                          saveSettings({
                            home_cards: { ...(dash.settings.home_cards || {}), [key]: !enabled },
                          })
                        }
                      />
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="m3-chips" style={{ justifyContent: "flex-end", marginTop: 10 }}>
              <button
                className="m3-btn outlined"
                onClick={() => {
                  const allOn: Record<string, boolean> = {};
                  for (const k of DEFAULT_HOME_ORDER) allOn[k] = true;
                  saveSettings({ home_cards: allOn, home_card_order: DEFAULT_HOME_ORDER });
                }}
              >
                <RotateCcw size={13} /> Reset Default
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Device & Setup Drawer (tucks raw ADB serials & diagnostics neatly out of Home) */}
      {setupDrawerOpen && dash && (
        <div className="m3-drawer-backdrop" onClick={() => setSetupDrawerOpen(false)}>
          <div className="m3-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="m3-drawer-sticky-head">
              <div className="m3-card-head">
                <div>
                  <h2 className="m3-title">Device &amp; Setup</h2>
                  <span className="m3-muted" style={{ fontSize: 12 }}>Pairing, USB tunnel &amp; hardware readiness</span>
                </div>
                <button className="m3-win-btn" onClick={() => setSetupDrawerOpen(false)}><X size={16} /></button>
              </div>
            </div>
            <div className="m3-card tonal" style={{ gap: 8 }}>
              <strong style={{ fontSize: 12.5 }}>Connected Device</strong>
              <div className="m3-row" style={{ padding: 0 }}>
                <span>{friendlyDeviceName(dash.connection.peer_name, dash.settings.device_friendly_names, dash.connection.peer_device_id)}</span>
                <button className="m3-btn outlined" style={{ padding: "4px 10px", fontSize: 12 }} onClick={() => { invoke("disconnect_session").then(refreshCore); setSetupDrawerOpen(false); }}>
                  Disconnect
                </button>
              </div>
            </div>
            <div className="m3-card tonal" style={{ gap: 6 }}>
              <strong style={{ fontSize: 12.5 }}>USB &amp; LAN Diagnostics</strong>
              {(dash.adb_devices ?? []).map((d) => (
                <div className="m3-row" key={d.serial} style={{ padding: "2px 0" }}>
                  <span className="m3-mono" style={{ fontSize: 11.5 }}>{d.model || "USB Device"} · {d.state}</span>
                  <span className={`m3-mini-tag ${d.reverse_active ? "ok" : "warn"}`}>{d.reverse_active ? "Tunnel ON" : "Pending"}</span>
                </div>
              ))}
              <div className="m3-chips" style={{ flexWrap: "wrap", marginTop: 4 }}>
                <button className="m3-btn tonal" onClick={() => { setSetupDrawerOpen(false); setShowPairCard(true); }}>
                  <QrCode size={13} /> Pair Another Phone
                </button>
                <button className="m3-btn outlined" onClick={() => { setSetupDrawerOpen(false); setTab("health"); }}>
                  Open Health &amp; Logs
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Synced Quick Scratchpad & Snippet Vault Drawer */}
      {scratchpadOpen && (
        <div className="m3-drawer-backdrop" onClick={() => setScratchpadOpen(false)}>
          <div className="m3-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="m3-drawer-sticky-head">
              <div className="m3-card-head">
                <div>
                  <h2 className="m3-title"><StickyNote size={17} /> Quick Scratchpad</h2>
                  <span className="m3-muted" style={{ fontSize: 12 }}>Zero-cloud notes &amp; snippets synced straight to your phone.</span>
                </div>
                <button className="m3-win-btn" onClick={() => setScratchpadOpen(false)}><X size={16} /></button>
              </div>
            </div>
            <textarea
              className="m3-textarea"
              rows={8}
              value={scratchpad.content}
              placeholder="Jot notes, links, or commands…"
              onChange={(e) => setScratchpad((s) => ({ ...s, content: e.target.value }))}
            />
            <button
              className="m3-btn"
              onClick={() =>
                invoke<ScratchpadState>("save_scratchpad", { content: scratchpad.content, snippets: scratchpad.snippets })
                  .then((res) => {
                    setScratchpad(res);
                    notify("info", "Scratchpad saved & synced!");
                  })
              }
            >
              <Send size={13} /> Save &amp; Sync to Phone
            </button>
            <div className="m3-card tonal" style={{ gap: 8 }}>
              <strong style={{ fontSize: 12.5 }}>Reusable Snippets</strong>
              <div style={{ display: "flex", gap: 6 }}>
                <input
                  className="m3-select"
                  value={newSnippetDraft}
                  onChange={(e) => setNewSnippetDraft(e.target.value)}
                  placeholder="Add address, email, or command…"
                />
                <button
                  className="m3-btn tonal"
                  onClick={() => {
                    if (!newSnippetDraft.trim()) return;
                    const next = [...scratchpad.snippets, newSnippetDraft.trim()];
                    invoke<ScratchpadState>("save_scratchpad", { content: scratchpad.content, snippets: next })
                      .then((res) => {
                        setScratchpad(res);
                        setNewSnippetDraft("");
                      });
                  }}
                >
                  Add
                </button>
              </div>
              {scratchpad.snippets.map((sn, i) => (
                <div key={`${sn}_${i}`} className="m3-row" style={{ padding: "5px 8px", borderRadius: 10, background: "var(--md-surface-high)", fontSize: 12 }}>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "74%" }}>{sn}</span>
                  <div style={{ display: "flex", gap: 4 }}>
                    <button className="m3-win-btn" title="Copy" onClick={() => { navigator.clipboard?.writeText(sn); notify("info", "Copied snippet"); }}>
                      <Check size={12} />
                    </button>
                    <button
                      className="m3-win-btn close"
                      title="Delete"
                      onClick={() => {
                        const next = scratchpad.snippets.filter((_, idx) => idx !== i);
                        invoke<ScratchpadState>("save_scratchpad", { content: scratchpad.content, snippets: next }).then(setScratchpad);
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Visual Sidebar Modules Drawer */}
      {modulesDrawerOpen && dash && (
        <div className="m3-drawer-backdrop" onClick={() => setModulesDrawerOpen(false)}>
          <div className="m3-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="m3-card-head">
              <div>
                <h2 className="m3-title"><LayoutGrid size={17} /> Sidebar Modules</h2>
                <span className="m3-muted" style={{ fontSize: 12 }}>Hide unused tools to keep BridgerDroid razor-clean.</span>
              </div>
              <button className="m3-win-btn" onClick={() => setModulesDrawerOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {RAIL_MODULE_LIST.map(([key, label]) => {
                const enabled = dash.settings.modules[key] !== false;
                return (
                  <div className="m3-row" key={key} style={{ padding: "8px 12px", borderRadius: 12, background: "var(--md-surface-high)" }}>
                    <span style={{ fontWeight: 500, fontSize: 13 }}>{label}</span>
                    <M3Switch
                      checked={enabled}
                      label={label}
                      onChange={() =>
                        saveSettings({ modules: { ...dash.settings.modules, [key]: !enabled } })
                      }
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {wizardOpen && dash && (
        <SetupWizard
          settings={dash.settings}
          connected={connected}
          onSaveSettings={saveSettings}
          onClose={() => {
            setWizardOpen(false);
            setWizardDismissed(true);
          }}
          notify={notify}
        />
      )}

      {feedbackOpen && (
        <div className="m3-drawer-backdrop" onClick={() => setFeedbackOpen(false)}>
          <div className="m3-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="m3-card-head">
              <div>
                <h2 className="m3-title"><Send size={16} /> Quick Feedback</h2>
                <span className="m3-muted" style={{ fontSize: 12 }}>Sent privately to BridgerBase — zero tracking cookies or IPs.</span>
              </div>
              <button className="m3-win-btn" onClick={() => setFeedbackOpen(false)}><X size={16} /></button>
            </div>
            <div className="m3-chips" style={{ flexWrap: "wrap" }}>
              {(["bug", "crash", "feature", "help", "praise"] as const).map((c) => (
                <button
                  key={c}
                  className={`m3-swatch ${fbCat === c ? "active" : ""}`}
                  style={{ textTransform: "capitalize" }}
                  onClick={() => setFbCat(c)}
                >
                  {c}
                </button>
              ))}
            </div>
            <textarea
              className="m3-textarea"
              rows={5}
              maxLength={12000}
              value={fbMsg}
              placeholder="What happened or what would make BridgerDroid better?"
              onChange={(e) => setFbMsg(e.target.value)}
            />
            <div className="m3-field">
              <label>Optional reply contact (GitHub / Reddit / email)</label>
              <input
                className="m3-select"
                maxLength={200}
                value={fbContact}
                placeholder="Optional"
                onChange={(e) => setFbContact(e.target.value)}
              />
            </div>
            <div className="m3-row" style={{ padding: "2px 0" }}>
              <span style={{ fontSize: 12.5 }}>Attach redacted system summary (no IP/MAC/chats)</span>
              <M3Switch checked={fbDiag} onChange={setFbDiag} />
            </div>
            <div className="m3-chips" style={{ justifyContent: "flex-end" }}>
              <button
                className="m3-btn"
                disabled={fbSending || !fbMsg.trim()}
                onClick={() => {
                  setFbSending(true);
                  invoke<number>("submit_feedback_to_hub", {
                    category: fbCat,
                    message: fbMsg,
                    contact: fbContact || null,
                    includeDiag: fbDiag,
                  })
                    .then((id) => {
                      notify("info", `Thanks! Submitted #${id} to BridgerBase.`);
                      setFbMsg("");
                      setFeedbackOpen(false);
                    })
                    .catch((e) => notify("warn", String(e)))
                    .finally(() => setFbSending(false));
                }}
              >
                <Send size={13} /> {fbSending ? "Sending…" : "Send Feedback"}
              </button>
            </div>
          </div>
        </div>
      )}

      {updatePromptOpen && updateInfo?.update_available && (
        <div
          className="m3-modal-backdrop"
          style={{ position: "fixed", inset: 0, zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(10, 12, 18, 0.92)", backdropFilter: "blur(12px)", padding: 24 }}
        >
          <div className="m3-card" style={{ maxWidth: 520, width: "100%", padding: 28, display: "flex", flexDirection: "column", gap: 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
              <div>
                <div style={{ fontSize: 12, fontWeight: 600, opacity: 0.7, textTransform: "uppercase", letterSpacing: 0.6 }}>BridgerDroid Update Available</div>
                <h2 style={{ margin: "4px 0 0", fontSize: 22 }}>v{updateInfo.latest_version} is ready</h2>
              </div>
              <span className="m3-chip">Installed v{updateInfo.current_version}</span>
            </div>
            <div style={{ maxHeight: 220, overflowY: "auto", fontSize: 13.5, lineHeight: 1.55, opacity: 0.9, whiteSpace: "pre-wrap", background: "rgba(255,255,255,0.04)", padding: 14, borderRadius: 12 }}>
              {updateInfo.notes || "New features, performance improvements, and stability fixes."}
            </div>
            <div className="m3-chips" style={{ justifyContent: "flex-end", gap: 10, flexWrap: "wrap" }}>
              <button
                className="m3-btn text"
                onClick={() => {
                  localStorage.setItem("bd_skipped_update_ver", updateInfo.latest_version);
                  setUpdatePromptOpen(false);
                }}
              >
                Skip v{updateInfo.latest_version}
              </button>
              <button className="m3-btn outlined" onClick={() => setUpdatePromptOpen(false)}>
                Not Now
              </button>
              {updateInfo.installer_url && updateInfo.checksums_url ? (
                <button
                  className="m3-btn"
                  disabled={installingUpdate}
                  onClick={() => {
                    setInstallingUpdate(true);
                    invoke<string>("download_and_install_update", {
                      installerUrl: updateInfo.installer_url,
                      checksumsUrl: updateInfo.checksums_url,
                    })
                      .then((m) => {
                        notify("info", m);
                        setUpdatePromptOpen(false);
                      })
                      .catch((e) => notify("err", String(e)))
                      .finally(() => setInstallingUpdate(false));
                  }}
                >
                  {installingUpdate ? "Verifying & Installing…" : "Update Now"}
                </button>
              ) : (
                <button
                  className="m3-btn"
                  onClick={() => {
                    invoke("open_external_url", { url: updateInfo.release_url });
                    setUpdatePromptOpen(false);
                  }}
                >
                  Download Update
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} actions={paletteActions} />

      {shortcutsOpen && (
        <div className="m3-palette-backdrop" style={{ alignItems: "center", paddingTop: 0 }} onClick={() => setShortcutsOpen(false)}>
          <div className="m3-card" style={{ width: "min(580px, 94vw)", maxHeight: "84vh", overflowY: "auto", gap: 14 }} onClick={(e) => e.stopPropagation()}>
            <div className="m3-card-head">
              <div>
                <h2 className="m3-title"><HelpCircle size={17} /> Keyboard Shortcuts &amp; Gestures</h2>
                <span className="m3-muted" style={{ fontSize: 12 }}>Quick controls across Desktop, Interactive Mirror, and Gallery</span>
              </div>
              <button className="m3-win-btn" onClick={() => setShortcutsOpen(false)} title="Close (Esc)">
                <X size={16} />
              </button>
            </div>
            <div className="m3-shortcut-grid">
              <div className="m3-shortcut-group">
                <div className="m3-shortcut-heading">Global &amp; Navigation</div>
                <div className="m3-shortcut-row"><span>Command Palette</span><span className="m3-kbd">Ctrl+K</span></div>
                <div className="m3-shortcut-row"><span>Shortcuts Cheat Sheet</span><span className="m3-kbd">?</span></div>
                <div className="m3-shortcut-row"><span>Toggle Multi Control</span><span className="m3-kbd">Ctrl+Alt+P</span></div>
                <div className="m3-shortcut-row"><span>Auto-Type Latest OTP</span><span className="m3-kbd">Ctrl+Shift+V</span></div>
              </div>
              <div className="m3-shortcut-group">
                <div className="m3-shortcut-heading">Interactive Mirror &amp; PiP</div>
                <div className="m3-shortcut-row"><span>Tap / Hold Long-Press</span><span className="m3-kbd">Click / Hold</span></div>
                <div className="m3-shortcut-row"><span>Android Back / Home</span><span className="m3-kbd">Right / Middle Click</span></div>
                <div className="m3-shortcut-row"><span>Scroll / Pinch Zoom</span><span className="m3-kbd">Wheel / Ctrl+Wheel</span></div>
                <div className="m3-shortcut-row"><span>Type / Backspace / Back</span><span className="m3-kbd">Keys / Esc</span></div>
              </div>
              <div className="m3-shortcut-group">
                <div className="m3-shortcut-heading">Native Gallery</div>
                <div className="m3-shortcut-row"><span>Next / Previous Photo</span><span className="m3-kbd">← / →</span></div>
                <div className="m3-shortcut-row"><span>Quick-Look Lightbox</span><span className="m3-kbd">Space</span></div>
                <div className="m3-shortcut-row"><span>Copy Uncompressed Original</span><span className="m3-kbd">Ctrl+C</span></div>
                <div className="m3-shortcut-row"><span>Extract Text (Windows OCR)</span><span className="m3-kbd">O</span></div>
                <div className="m3-shortcut-row"><span>Delete on Phone / Close</span><span className="m3-kbd">Del / Esc</span></div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
