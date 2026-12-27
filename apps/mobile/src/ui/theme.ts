/** Every colour, typeface and size in the app. The look changes here; the screens only name these. */
import type { TextStyle } from "react-native";

export const color = {
  paper: "#FAFAF8", card: "#FFFFFF", sunk: "#F3F0EA", button: "#F0EDE8", line: "#E8E4DE",
  ink: "#1C1815", soft: "#655F58", onDark: "#FAFAF8", onDarkSoft: "#CFC8BF",
  accent: "#A8241C", onAccent: "#FFFFFF", accentTint: "#F8ECEA",
  marked: "#F3D9D5", markedWhole: "#FAEFED",
};
export const covers = ["#A8241C", "#1F4A80", "#4A4843", "#7A4C0E", "#2F5D50", "#5B2C54"];
/** Neighbours in the library differ, and so do books six apart. */
export const coverOf = (bookId: number) => covers[(bookId + Math.floor(bookId / covers.length)) % covers.length]!;

export const font = {
  display: "CormorantGaramond_600SemiBold", text: "Figtree_400Regular", strong: "Figtree_600SemiBold",
  arabic: "Amiri_400Regular", urdu: "NotoNastaliqUrdu_400Regular", urduBold: "NotoNastaliqUrdu_700Bold",
};
export const space = { gutter: 20 };

type Variant = "hero" | "title" | "body" | "strong" | "small" | "smallStrong";
export const type: Record<Variant, TextStyle> = {
  hero: { fontFamily: font.display, fontSize: 38, lineHeight: 44 },
  title: { fontFamily: font.display, fontSize: 25, lineHeight: 30 },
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
