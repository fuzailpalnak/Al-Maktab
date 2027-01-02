/** Every colour, typeface and size in the app. The look changes here; the screens only name these. */
import { createContext, use } from "react";
import type { TextStyle } from "react-native";
import { isShamela, SHAMELA } from "../study/shamela.ts";

export const color = {
  paper: "#FAFAF8", warm: "#F7E6E0", card: "#FFFFFF", sunk: "#F3F0EA", button: "#F0EDE8", line: "#E8E4DE",
  ink: "#1C1815", soft: "#655F58", onDark: "#FAFAF8", onDarkSoft: "#CFC8BF",
  accent: "#A8241C", onAccent: "#FFFFFF", accentTint: "#F8ECEA",
  /** Points of the star still to be lit. */
  unlit: "#E3D3CC",
  /** Behind the chosen place in the bar at the bottom. */
  place: "#F3D9D5",
  /** Words with notes, as with a marker pen. */
  marked: "#FCEBA4", markedWhole: "#FEF8E1", /** Noted words of the text that is being studied */ markedNow: "#F9DA6B", /** Words chosen just now */ lit: "#F5C93F",
  /** What was noted somewhere else and stands here as a reference: never in the colours of the notes of this place. */
  refer: "#2F5D7C", referTint: "#E8F0F5", referMark: "#CFE1EC",
  /** What stands on ink, on the accent when it marks a choice, and the chosen half of a switch. */
  onInk: "#FAFAF8", onChoice: "#FFFFFF", thumb: "#FFFFFF",
};
export type Colors = Record<keyof typeof color, string>;
/** The same colours for reading in the dark. Only the reader has a night page. */
export const nightPage: Colors = {
  ...color, paper: "#171311", card: "#241E1A", sunk: "#2E2722", button: "#2E2722", line: "#382F29",
  ink: "#F1EAE1", soft: "#B8AEA3", accent: "#F0978B", accentTint: "#3A2320", marked: "#574514", markedWhole: "#292315", markedNow: "#6B5617", lit: "#806512",
  refer: "#9CC4DE", referTint: "#1D2A33", referMark: "#27414F",
  onInk: "#171311", onChoice: "#171311", thumb: "#4D423A",
};
/** How someone likes to read: the height of the Arabic, what stands under it, day or night. */
export interface Page { size: number; ur: boolean; en: boolean; night: boolean }
export const SIZES = [21, 25, 29, 33, 37];
export const PAGE: Page = { size: 25, ur: false, en: false, night: false };
export const Palette = createContext<Colors>(color);
/** The colours of the page this is on. */
export const useColor = () => use(Palette);
/** Light falls on a surface from above: its light, own and shaded tone. */
export type Tones = readonly [string, string, string];
export const rubric: Tones = ["#C03A2D", "#A8241C", "#74180F"];
/** The main button: light on its upper edge. */
export const press: Tones = ["#B8332A", "#A8241C", "#9C1F18"];
export const night: Tones = ["#332B26", "#1C1815", "#1C1815"];
export const covers: Tones[] = [rubric, ["#34649C", "#1F4A80", "#122F55"], ["#77446F", "#5B2C54", "#3A1935"], ["#3F7465", "#2A5A4D", "#173A31"], ["#9A6A28", "#7A4C0E", "#4F2F05"], ["#66635B", "#4A4843", "#2E2C28"]];
/** A colour for each teacher. The red is left out: it marks words and choices. By night they are lighter, as the letters on them are dark. */
const TEACHERS = ["#5B2C54", "#2A5A4D", "#1F4A80", "#7A4C0E", "#4A4843"], TEACHERS_NIGHT = ["#CDA3C6", "#8FC4B2", "#9DBCE4", "#DDB377", "#BDB8AE"];
export const teacherTones = (page: Colors) => (page.onInk === nightPage.onInk ? TEACHERS_NIGHT : TEACHERS);
/** Neighbours in the library differ, and so do books six apart. */
export const coverOf = (bookId: number) => covers[(isShamela(bookId) ? bookId - SHAMELA + 3 : bookId + Math.floor(bookId / covers.length)) % covers.length]!;

export const font = {
  display: "CormorantGaramond_600SemiBold", text: "Figtree_400Regular", strong: "Figtree_600SemiBold",
  arabic: "Amiri_400Regular", urdu: "NotoNastaliqUrdu_400Regular", urduBold: "NotoNastaliqUrdu_700Bold",
};
export const space = { gutter: 20 };

type Variant = "hero" | "title" | "body" | "strong" | "small" | "smallStrong";
export const type: Record<Variant, TextStyle> = {
  hero: { fontVariant: ["lining-nums"], fontFamily: font.display, fontSize: 40, lineHeight: 45 },
  title: { fontVariant: ["lining-nums"], fontFamily: font.display, fontSize: 28, lineHeight: 32 },
  body: { fontFamily: font.text, fontSize: 16, lineHeight: 24 },
  strong: { fontFamily: font.strong, fontSize: 16, lineHeight: 22 },
  small: { fontFamily: font.text, fontSize: 13, lineHeight: 19 },
  smallStrong: { fontFamily: font.strong, fontSize: 13, lineHeight: 19 },
};
/** Tight lines cut harakat off, and Nastaliq stands far higher than it is wide. */
export function script(lang: string, size: number, bold = false): TextStyle {
  if (lang === "ur") return { fontFamily: bold ? font.urduBold : font.urdu, fontSize: size, lineHeight: Math.round(size * 2.3), writingDirection: "rtl", textAlign: "right" };
  if (lang === "ar") return { fontFamily: font.arabic, fontSize: size, lineHeight: Math.round(size * 2.05), writingDirection: "rtl", textAlign: "right" };
  return { fontFamily: bold ? font.strong : font.text, fontSize: size, lineHeight: Math.round(size * 1.5) };
}
