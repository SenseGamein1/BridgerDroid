export interface AccentPreset {
  id: string;
  label: string;
  hex: string;
}

export const ACCENT_PRESETS: AccentPreset[] = [
  { id: "system", label: "Windows Accent", hex: "#818CF8" },
  { id: "#818CF8", label: "Indigo Arc", hex: "#818CF8" },
  { id: "#38BDF8", label: "Ocean Cyan", hex: "#38BDF8" },
  { id: "#10B981", label: "Emerald Sage", hex: "#10B981" },
  { id: "#A78BFA", label: "Royal Violet", hex: "#A78BFA" },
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
  const validHex = /^#[0-9a-fA-F]{6}$/.test(seedHex) ? seedHex : "#818CF8";
  const { h, s } = hexToHsl(validHex);
  const sat = Math.max(38, Math.min(76, s));
  // Strict 3-5% neutral surface cap so saturated phone wallpapers NEVER turn dark cards muddy brown/maroon
  const neutralSat = Math.max(3, Math.min(5, Math.round(sat * 0.06)));
  const isDark = mode === "dark" || mode === "amoled";
  const isAmoled = mode === "amoled";

  const root = document.documentElement;
  root.setAttribute("data-theme", isAmoled ? "amoled" : isDark ? "dark" : "light");
  root.style.setProperty("--seed-rgb", hexToRgbTuple(validHex));

  const tokens: Record<string, string> = isDark
    ? {
        "--md-bg": isAmoled ? "#000000" : "#09090B",
        "--md-surface": isAmoled ? "#060608" : `hsl(${h} ${neutralSat}% 7.2%)`,
        "--md-surface-high": isAmoled ? "#0E0F13" : `hsl(${h} ${neutralSat}% 11%)`,
        "--md-surface-highest": isAmoled ? "#161820" : `hsl(${h} ${neutralSat + 1}% 15.5%)`,
        "--md-text": "#FAFAFA",
        "--md-text-muted": "#A1A1AA",
        "--md-outline": isAmoled ? "rgba(255,255,255,0.11)" : "rgba(255,255,255,0.085)",
        "--md-primary": `hsl(${h} ${Math.min(82, sat)}% 74%)`,
        "--md-on-primary": "#09090B",
        "--md-primary-container": `hsl(${h} ${Math.min(40, Math.max(20, sat - 24))}% 19%)`,
        "--md-on-primary-container": `hsl(${h} 80% 93%)`,
        "--md-indicator": `hsl(${h} ${Math.min(38, Math.max(18, sat - 26))}% 18%)`,
        "--md-ok-bg": "rgba(52, 211, 153, 0.13)",
        "--md-ok-text": "#34D399",
        "--md-warn-bg": "rgba(251, 191, 36, 0.13)",
        "--md-warn-text": "#FBBF24",
        "--md-err-bg": "rgba(248, 113, 113, 0.14)",
        "--md-err-text": "#F87171",
      }
    : {
        "--md-bg": "#F7F8FA",
        "--md-surface": "#FFFFFF",
        "--md-surface-high": "#F1F3F7",
        "--md-surface-highest": "#E6E9F0",
        "--md-text": "#09090B",
        "--md-text-muted": "#52525B",
        "--md-outline": "rgba(9, 9, 11, 0.11)",
        "--md-primary": `hsl(${h} ${Math.min(80, sat + 4)}% 46%)`,
        "--md-on-primary": "#FFFFFF",
        "--md-primary-container": `hsl(${h} ${Math.min(80, sat + 8)}% 92%)`,
        "--md-on-primary-container": `hsl(${h} ${sat}% 20%)`,
        "--md-indicator": `hsl(${h} ${Math.min(80, sat + 8)}% 91%)`,
        "--md-ok-bg": "#DCFCE7",
        "--md-ok-text": "#047857",
        "--md-warn-bg": "#FEF3C7",
        "--md-warn-text": "#B45309",
        "--md-err-bg": "#FEE2E2",
        "--md-err-text": "#B91C1C",
      };

  for (const [k, v] of Object.entries(tokens)) {
    root.style.setProperty(k, v);
  }
}
