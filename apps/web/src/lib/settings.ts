import { createStore } from "./store.ts";

export interface Settings {
  ar: boolean; ur: boolean; en: boolean;
  harakat: boolean;
  size: number;
  theme: "system" | "light" | "dark";
}
/** How this reader likes to read. */
export const settings = createStore<Settings>("almaktab.settings", {
  ar: true, ur: true, en: true, harakat: true, size: 1, theme: "system",
}, ({ theme }) => {
  // public/theme.js does the same before the first paint
  if (theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
});

export const LANGUAGES = [["ar", "Arabic"], ["ur", "Urdu"], ["en", "Roman"]] as const;

/** At least one language stays on, or the page would be empty. */
export function toggleLanguage(key: "ar" | "ur" | "en") {
  const s = settings.get();
  if (s[key] && LANGUAGES.filter(([k]) => s[k]).length === 1) return;
  settings.set({ [key]: !s[key] });
}

export const isDark = (theme: Settings["theme"]) =>
  theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
