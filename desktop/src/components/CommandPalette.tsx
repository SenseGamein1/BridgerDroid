import { useEffect, useMemo, useRef, useState } from "react";
import { Command, CornerDownLeft, Search } from "lucide-react";

export interface PaletteAction {
  id: string;
  label: string;
  category: string;
  hint?: string;
  run: () => void;
}

export function CommandPalette({
  open,
  onClose,
  actions,
}: {
  open: boolean;
  onClose: () => void;
  actions: PaletteAction[];
}) {
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setCursor(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions.slice(0, 20);
    const terms = q.split(/\s+/).filter(Boolean);
    return actions
      .filter((a) => {
        const hay = `${a.label} ${a.category} ${a.hint ?? ""}`.toLowerCase();
        return terms.every((t) => hay.includes(t));
      })
      .slice(0, 22);
  }, [actions, query]);

  useEffect(() => {
    if (cursor >= filtered.length) setCursor(0);
  }, [filtered.length, cursor]);

  if (!open) return null;

  return (
    <div className="m3-palette-backdrop" onClick={onClose}>
      <div className="m3-palette" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Command Palette">
        <div className="m3-palette-input-row">
          <Search size={16} style={{ opacity: 0.65, flexShrink: 0 }} />
          <input
            ref={inputRef}
            value={query}
            placeholder="Jump to view, Meeting Mode, Stealth, export profile, switch audio, paste clip…"
            onChange={(e) => {
              setQuery(e.target.value);
              setCursor(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                onClose();
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                setCursor((c) => (c + 1) % Math.max(1, filtered.length));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setCursor((c) => (c - 1 + Math.max(1, filtered.length)) % Math.max(1, filtered.length));
              } else if (e.key === "Enter" && filtered[cursor]) {
                e.preventDefault();
                filtered[cursor].run();
                onClose();
              }
            }}
          />
          <span className="bd-kbd">Esc</span>
        </div>
        <div className="m3-palette-list">
          {filtered.length === 0 ? (
            <div className="m3-muted" style={{ padding: 22, textAlign: "center", fontSize: 13 }}>
              No matching commands for “{query}”.
            </div>
          ) : (
            filtered.map((a, idx) => (
              <button
                key={a.id}
                className={`m3-palette-item ${idx === cursor ? "active" : ""}`}
                onMouseEnter={() => setCursor(idx)}
                onClick={() => {
                  a.run();
                  onClose();
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                  <Command size={13} style={{ opacity: 0.55, flexShrink: 0 }} />
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {a.label}
                  </span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                  {a.hint && <span className="bd-kbd">{a.hint}</span>}
                  <span
                    className="m3-muted"
                    style={{
                      fontSize: 11,
                      padding: "2px 7px",
                      borderRadius: 6,
                      background: "var(--surface-control)",
                    }}
                  >
                    {a.category}
                  </span>
                </div>
              </button>
            ))
          )}
        </div>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "8px 14px",
            borderTop: "1px solid var(--outline-subtle)",
            fontSize: 11,
            color: "var(--ink-muted)",
          }}
        >
          <span>{filtered.length} commands</span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <span className="bd-kbd">↑↓</span> Navigate
            <span className="bd-kbd" style={{ display: "inline-flex", alignItems: "center" }}>
              <CornerDownLeft size={10} />
            </span>{" "}
            Run
          </span>
        </div>
      </div>
    </div>
  );
}
