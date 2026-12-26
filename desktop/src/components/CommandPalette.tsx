import { useEffect, useMemo, useRef, useState } from "react";
import { Command, Search } from "lucide-react";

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
    if (!q) return actions.slice(0, 18);
    return actions
      .filter(
        (a) =>
          a.label.toLowerCase().includes(q) ||
          a.category.toLowerCase().includes(q) ||
          (a.hint ?? "").toLowerCase().includes(q)
      )
      .slice(0, 20);
  }, [actions, query]);

  useEffect(() => {
    if (cursor >= filtered.length) setCursor(0);
  }, [filtered.length, cursor]);

  if (!open) return null;

  return (
    <div className="m3-palette-backdrop" onClick={onClose}>
      <div className="m3-palette" onClick={(e) => e.stopPropagation()}>
        <div className="m3-palette-input-row">
          <Search size={17} style={{ opacity: 0.65 }} />
          <input
            ref={inputRef}
            value={query}
            placeholder="Jump to view, ring phone, snip to phone, switch audio, run dock tile…"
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
          <span className="m3-kbd">Esc</span>
        </div>
        <div className="m3-palette-list">
          {filtered.length === 0 ? (
            <div className="m3-muted" style={{ padding: 18, textAlign: "center" }}>
              No matching command.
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
                <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                  <Command size={13} style={{ opacity: 0.6 }} />
                  <span>{a.label}</span>
                </div>
                <span className="m3-muted" style={{ fontSize: 11.5 }}>
                  {a.hint || a.category}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
