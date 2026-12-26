export interface SmartChip {
  id: string;
  kind: "clean_url" | "url" | "hex" | "phone" | "upi" | "tracking";
  label: string;
  value: string;
}

const TRACKING_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "fbclid",
  "gclid",
  "igshid",
  "si",
  "ref",
  "ref_src",
  "spm",
]);

export function cleanTrackingUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    let removed = false;
    for (const k of Array.from(u.searchParams.keys())) {
      if (TRACKING_PARAMS.has(k.toLowerCase())) {
        u.searchParams.delete(k);
        removed = true;
      }
    }
    return removed ? u.toString() : null;
  } catch {
    return null;
  }
}

export function detectClipChips(text: string): SmartChip[] {
  const t = text.trim();
  if (!t || t.length > 500) return [];
  const chips: SmartChip[] = [];

  if (/^https?:\/\/\S+$/i.test(t)) {
    const cleaned = cleanTrackingUrl(t);
    if (cleaned) {
      chips.push({ id: "clean", kind: "clean_url", label: "Clean tracking URL", value: cleaned });
    }
    chips.push({ id: "open", kind: "url", label: "Open on Phone", value: t });
  }
  if (/^#[0-9a-f]{6}$/i.test(t)) {
    chips.push({ id: "hex", kind: "hex", label: t.toUpperCase(), value: t });
  }
  if (/^upi:\/\/pay\?/i.test(t)) {
    chips.push({ id: "upi", kind: "upi", label: "Open UPI on Phone", value: t });
  }
  if (/^\+?[0-9][0-9\s\-()]{6,16}$/.test(t) && t.replace(/\D/g, "").length >= 7) {
    const digits = t.replace(/[^\d+]/g, "");
    chips.push({ id: "dial", kind: "phone", label: `Copy digits (${digits})`, value: digits });
  }
  if (/^(1Z[0-9A-Z]{16}|[A-Z]{2}\d{9}[A-Z]{2}|\d{12,18})$/i.test(t)) {
    chips.push({ id: "track", kind: "tracking", label: "Copy Tracking ID", value: t });
  }
  return chips;
}
