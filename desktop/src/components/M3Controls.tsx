import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

const KNOWN_MODELS: Record<string, string> = {
  "SM-E426B": "Galaxy F42 5G",
  "SM-S918B": "Galaxy S23 Ultra",
  "SM-S928B": "Galaxy S24 Ultra",
  "SM-S921B": "Galaxy S24",
  "SM-S911B": "Galaxy S23",
  "SM-A546B": "Galaxy A54 5G",
  "SM-A556B": "Galaxy A55 5G",
  "SM-A346B": "Galaxy A34 5G",
  "SM-M346B": "Galaxy M34 5G",
  "SM-F946B": "Galaxy Z Fold5",
  "SM-F731B": "Galaxy Z Flip5",
  "CPH2449": "OnePlus 11",
  "CPH2573": "OnePlus 12",
  "NE2215": "OnePlus 10 Pro",
};

export function friendlyDeviceName(
  rawName: string | null | undefined,
  customMap?: Record<string, string>,
  deviceId?: string | null
): string {
  if (deviceId && customMap?.[deviceId]?.trim()) return customMap[deviceId].trim();
  if (!rawName) return "Android Phone";
  const upper = rawName.toUpperCase();
  for (const [code, label] of Object.entries(KNOWN_MODELS)) {
    if (upper.includes(code)) return label;
  }
  return rawName;
}

export function M3Switch({
  checked,
  onChange,
  title,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  title?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      title={title}
      className={`m3-switch ${checked ? "on" : ""}`}
      onClick={() => onChange(!checked)}
    />
  );
}

export function M3ToggleChip({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      className={`m3-toggle-chip ${checked ? "active" : ""}`}
      onClick={() => onChange(!checked)}
    >
      {checked && <Check size={12} />}
      <span>{label}</span>
    </button>
  );
}

export function M3Segmented<T extends string | number>({
  options,
  value,
  onChange,
}: {
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <div className="m3-segmented" role="tablist">
      {options.map((opt) => (
        <button
          key={String(opt.value)}
          type="button"
          role="tab"
          aria-selected={value === opt.value}
          className={`m3-seg-btn ${value === opt.value ? "active" : ""}`}
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

export function M3Select<T extends string | number>({
  options,
  value,
  onChange,
  minWidth = 128,
}: {
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (next: T) => void;
  minWidth?: number;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const current = options.find((o) => o.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDocClick);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDocClick);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="m3-menu-wrap" ref={wrapRef} style={{ minWidth }}>
      <button
        type="button"
        className={`m3-menu-trigger ${open ? "open" : ""}`}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="m3-menu-label">{current?.label ?? String(value)}</span>
        <ChevronDown size={14} style={{ opacity: 0.7, flexShrink: 0 }} />
      </button>
      {open && (
        <div className="m3-menu-pop" role="listbox">
          {options.map((opt) => (
            <button
              key={String(opt.value)}
              type="button"
              role="option"
              aria-selected={opt.value === value}
              className={`m3-menu-item ${opt.value === value ? "active" : ""}`}
              onClick={() => {
                onChange(opt.value);
                setOpen(false);
              }}
            >
              <span>{opt.label}</span>
              {opt.value === value && <Check size={13} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const POWER_LABELS: Record<string, string> = {
  lock: "Lock screen",
  sleep: "Sleep PC",
  monitor_off: "Turn off display",
  restart: "Restart PC",
  shutdown: "Shut down PC",
  screenshot: "Take screenshot",
};

const MEDIA_LABELS: Record<string, string> = {
  play_pause: "Play / Pause",
  next: "Next track",
  prev: "Previous track",
  mute: "Mute audio",
};

export function KeycapRow({ actionKind, payload }: { actionKind: string; payload: string }) {
  if (actionKind === "hotkey") {
    const keys = payload.split("+").map((k) => k.trim()).filter(Boolean);
    return (
      <div className="m3-keycap-row">
        {keys.map((k, i) => (
          <span key={`${k}_${i}`} className="m3-keycap">
            {k === "." ? "Period" : k}
          </span>
        ))}
      </div>
    );
  }
  if (actionKind === "power") {
    return <span className="m3-muted" style={{ fontSize: 11.5 }}>{POWER_LABELS[payload] ?? payload}</span>;
  }
  if (actionKind === "media") {
    return <span className="m3-muted" style={{ fontSize: 11.5 }}>{MEDIA_LABELS[payload] ?? payload}</span>;
  }
  return <span className="m3-muted" style={{ fontSize: 11.5 }}>{payload}</span>;
}
