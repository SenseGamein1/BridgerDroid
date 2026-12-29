// desktop/src/components/BridgerPrimitives.tsx
import React from "react";

export function M3Switch({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={label}
      disabled={disabled}
      className="bd-switch"
      style={disabled ? { opacity: 0.45, cursor: "not-allowed" } : undefined}
      onClick={() => !disabled && onChange(!checked)}
    />
  );
}

export function SettingToggleRow({
  title,
  subtitle,
  checked,
  onChange,
  disabled,
  icon,
}: {
  title: string;
  subtitle?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  icon?: React.ReactNode;
}) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 16,
        padding: "10px 0",
      }}
    >
      <div style={{ minWidth: 0, flex: 1 }}>
        <div
          style={{
            fontSize: 13.5,
            fontWeight: 600,
            color: "var(--ink-primary)",
            display: "flex",
            alignItems: "center",
            gap: 8,
          }}
        >
          {icon}
          <span>{title}</span>
        </div>
        {subtitle && (
          <div style={{ fontSize: 12, color: "var(--ink-secondary)", marginTop: 2 }}>
            {subtitle}
          </div>
        )}
      </div>
      <M3Switch checked={checked} onChange={onChange} label={title} disabled={disabled} />
    </div>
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
    <div className="bd-segmented" role="group">
      {options.map((opt) => (
        <button
          key={String(opt.value)}
          type="button"
          className="bd-seg-btn"
          aria-pressed={value === opt.value}
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

export function KeycapCombo({ shortcut }: { shortcut: string }) {
  const keys = shortcut
    .replace(/^hotkey:\s*/i, "")
    .split("+")
    .map((k) => k.trim())
    .filter(Boolean);

  return (
    <span className="bd-keycaps">
      {keys.map((k, idx) => (
        <kbd key={`${k}-${idx}`} className="bd-kbd">
          {k === "." ? "Period" : k}
        </kbd>
      ))}
    </span>
  );
}

/** Bottom-left sidebar pill: shows the CONNECTED PHONE (never the PC's own hostname) */
export function SidebarDevicePill({
  deviceName,
  batteryPct,
  transport,
  rttMs,
  onClick,
}: {
  deviceName: string;
  batteryPct: number | null;
  transport: "USB" | "ADB Wi-Fi" | "LAN" | "OFFLINE";
  rttMs: number | null;
  onClick: () => void;
}) {
  const connected = transport !== "OFFLINE";
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        width: "100%",
        textAlign: "left",
        background: "var(--surface-card-raised)",
        border: "1px solid var(--outline-subtle)",
        borderRadius: 14,
        padding: "10px 12px",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
        cursor: "pointer",
      }}
    >
      <div style={{ minWidth: 0 }}>
        <div
          style={{
            fontSize: 13,
            fontWeight: 650,
            color: "var(--ink-primary)",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {connected ? deviceName : "No phone linked"}
        </div>
        <div
          className="bd-num"
          style={{ fontSize: 11.5, color: "var(--ink-secondary)", marginTop: 2 }}
        >
          {connected
            ? `${batteryPct != null ? `${batteryPct}% · ` : ""}${transport}${
                rttMs != null ? ` · ${rttMs} ms` : ""
              }`
            : "Click to pair or connect"}
        </div>
      </div>
      <span
        className="bd-status-dot"
        style={{
          color: connected ? "var(--ok)" : "var(--ink-muted)",
          flexShrink: 0,
        }}
      />
    </button>
  );
}
