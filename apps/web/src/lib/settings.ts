import type { Shown } from "./passages.ts";
import { createStore } from "./store.ts";

export const THEMES = [["paper", "Paper"], ["sepia", "Sepia"], ["night", "Night ink"]] as const;
export type Theme = (typeof THEMES)[number][0];

/** `ur` and `en`: whether the Urdu and the Roman stand under the Arabic, which always shows. */
export interface Settings extends Shown {
  harakat: boolean;
  size: number;
  /** Line spacing: 0 close, 1 normal, 2 open. Even the closest leaves room for harakat (styles.css). */
  leading: number;
  theme: string;
}
/** How this reader likes to read. */
export const settings = createStore<Settings>("almaktab.settings", {
  ur: false, en: false, harakat: true, size: 1, leading: 1, theme: "paper",
});

/** The chosen theme; settings kept before there were three say "dark", "light" or "system". */
export const themeOf = (kept: string): Theme =>
  (kept === "dark" ? "night" : THEMES.find(([key]) => key === kept)?.[0] ?? "paper");

export const TRANSLATIONS = [["ur", "اردو", "ur"], ["en", "Roman", "ur-Latn"]] as const;
