export interface AccentPreset {
  id: string;
  label: string;
  hex: string;
}

export const ACCENT_PRESETS: AccentPreset[] = [
  { id: "system", label: "Windows Accent", hex: "#727CF5" },
  { id: "#727CF5", label: "Indigo Arc", hex: "#727CF5" },
  { id: "#0EA5E9", label: "Ocean Blue", hex: "#0EA5E9" },
  { id: "#10B981", label: "Emerald Sage", hex: "#10B981" },
  { id: "#8B5CF6", label: "Royal Violet", hex: "#8B5CF6" },
  { id: "#F43F5E", label: "Coral Rose", hex: "#F43F5E" },
];

function hexToHsl(hex: string): { h: number; s: number; l: number } {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      default:
        h = (r - g) / d + 4;
        break;
    }
    h /= 6;
  }
  return {
    h: Math.round(h * 360),
    s: Math.round(s * 100),
    l: Math.round(l * 100),
  };
}

function hexToRgbTuple(hex: string): string {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `${r}, ${g}, ${b}`;
}

export function applyMaterialYouTheme(seedHex: string, mode: "light" | "dark" | "amoled") {
  const validHex = /^#[0-9a-fA-F]{6}$/.test(seedHex) ? seedHex : "#727CF5";
  const { h, s } = hexToHsl(validHex);
  const sat = Math.max(36, Math.min(78, s));
  // Keep dark surfaces calm neutral charcoal with a subtle 3–6% tonal tint — never maroon bleed!
  const neutralSat = Math.max(3, Math.min(6, Math.round(sat * 0.08)));
  const isDark = mode === "dark" || mode === "amoled";
  const isAmoled = mode === "amoled";

  const root = document.documentElement;
  root.setAttribute("data-theme", isAmoled ? "amoled" : isDark ? "dark" : "light");
  root.style.setProperty("--seed-rgb", hexToRgbTuple(validHex));

  const tokens: Record<string, string> = isDark
    ? {
        "--md-bg": isAmoled ? "#000000" : `hsl(${h} ${neutralSat}% 7%)`,
        "--md-surface": isAmoled ? "#050507" : `hsl(${h} ${neutralSat}% 10.5%)`,
        "--md-surface-high": isAmoled ? "#0c0d11" : `hsl(${h} ${neutralSat + 1}% 14.5%)`,
        "--md-surface-highest": isAmoled ? "#14161c" : `hsl(${h} ${neutralSat + 2}% 19%)`,
        "--md-text": `hsl(${h} 8% 94%)`,
        "--md-text-muted": `hsl(${h} 6% 66%)`,
        "--md-outline": isAmoled ? "#242832" : `hsl(${h} ${neutralSat + 2}% 24%)`,
        "--md-primary": `hsl(${h} ${Math.min(82, sat)}% 74%)`,
        "--md-on-primary": `hsl(${h} 35% 13%)`,
        "--md-primary-container": `hsl(${h} ${Math.min(44, Math.max(22, sat - 22))}% 22%)`,
        "--md-on-primary-container": `hsl(${h} 78% 92%)`,
        "--md-indicator": `hsl(${h} ${Math.min(40, Math.max(20, sat - 24))}% 21%)`,
        "--md-ok-bg": "rgba(16, 185, 129, 0.14)",
        "--md-ok-text": "#6ee7b7",
        "--md-warn-bg": "rgba(245, 158, 11, 0.14)",
        "--md-warn-text": "#fcd34d",
        "--md-err-bg": "rgba(239, 68, 68, 0.14)",
        "--md-err-text": "#fca5a5",
      }
    : {
        "--md-bg": `hsl(${h} ${neutralSat + 8}% 96%)`,
        "--md-surface": "#ffffff",
        "--md-surface-high": `hsl(${h} ${neutralSat + 12}% 93%)`,
        "--md-surface-highest": `hsl(${h} ${neutralSat + 14}% 89%)`,
        "--md-text": `hsl(${h} 20% 12%)`,
        "--md-text-muted": `hsl(${h} 10% 42%)`,
        "--md-outline": `hsl(${h} ${neutralSat}% 82%)`,
        "--md-primary": `hsl(${h} ${Math.min(82, sat + 4)}% 48%)`,
        "--md-on-primary": "#ffffff",
        "--md-primary-container": `hsl(${h} ${Math.min(85, sat + 10)}% 90%)`,
        "--md-on-primary-container": `hsl(${h} ${sat}% 20%)`,
        "--md-indicator": `hsl(${h} ${Math.min(85, sat + 10)}% 88%)`,
        "--md-ok-bg": "#dcfce7",
        "--md-ok-text": "#15803d",
        "--md-warn-bg": "#fef3c7",
        "--md-warn-text": "#b45309",
        "--md-err-bg": "#fee2e2",
        "--md-err-text": "#b91c1c",
      };

  for (const [k, v] of Object.entries(tokens)) {
    root.style.setProperty(k, v);
  }
}
