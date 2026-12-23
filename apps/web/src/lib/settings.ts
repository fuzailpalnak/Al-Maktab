import type { Shown } from "./passages.ts";
import { createStore } from "./store.ts";

/** `ur` and `en`: whether the Urdu and the Roman stand under the Arabic, which always shows. */
export interface Settings extends Shown {
  harakat: boolean;
  size: number;
  theme: "system" | "light" | "dark";
}
/** How this reader likes to read. */
export const settings = createStore<Settings>("almaktab.settings", {
  ur: false, en: false, harakat: true, size: 1, theme: "system",
}, ({ theme }) => {
  // public/theme.js does the same before the first paint
  if (theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
});

export const TRANSLATIONS = [["ur", "اردو", "ur"], ["en", "Roman", "ur-Latn"]] as const;

export const isDark = (theme: Settings["theme"]) =>
  theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
