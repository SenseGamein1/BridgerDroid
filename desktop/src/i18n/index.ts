import en from "./en.json";

const DICTS: Record<string, Record<string, string>> = {
  en,
};

let currentLocale = "en";

export function setLocale(locale: string) {
  if (DICTS[locale]) currentLocale = locale;
}

export function t(key: keyof typeof en): string {
  return DICTS[currentLocale]?.[key] ?? en[key] ?? key;
}
