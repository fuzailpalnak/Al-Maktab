import { useMemo, type ReactNode } from "react";
import { View } from "react-native";
import { subtitleOf, type Range, type Row } from "../study/model.ts";
import { Icon, Rule, T } from "../ui/parts.tsx";
import { Palette, PAGE, useColor, type Page } from "../ui/theme.ts";
import { UnitText, Words, type Line, type Look } from "../ui/unit-text.tsx";

export interface RowProps {
  row: Row; /** The row before it */ above: Row | undefined; page: Page; look: Look;
  onTap: (word: number, y: number) => void; onSlide?: (words: Range, done: boolean, y: number) => void; onReveal: (y: number, height: number) => void;
  dim?: boolean; /** The text that is being studied */ now?: boolean; /** Not that one: its letters are lighter */ quiet?: boolean;
  /** There is a bookmark here */ marked?: boolean;
  /** Right under the text */ children?: ReactNode;
}
/** A title or a text of the book, as it stands on the page. */
export function RowView({ row, above, page, look, onTap, onSlide, onReveal, dim, now, quiet, marked, children }: RowProps) {
  const color = useColor(), scale = page.size / PAGE.size, own = row.title.script, small = row.depth > 0;
  const lighter = useMemo(() => ({ ...color, ink: color.soft }), [color]);
  // a section stands in ink; what is inside it is lighter and a little smaller
  const heading = useMemo<Line[]>(() => (row.unit ? [] : [{
    text: own?.text ?? row.title.roman, bold: true, tone: small ? color.soft : color.ink,
    size: Math.round((row.lang === "ur" ? (small ? 18 : 21) : row.lang === "ar" ? (small ? 23 : 27) : small ? 17 : 20) * scale),
  }]), [row, own, small, color, scale]);
  const hands = { look, onTap, ...(onSlide && { onSlide }) };
  const around = now ? { backgroundColor: color.markedWhole, borderRadius: 16, marginHorizontal: -10, paddingHorizontal: 10, paddingTop: 4, paddingBottom: 8 } : undefined;
  const ribbon = marked && <View testID="ribbon" accessible accessibilityLabel="Bookmark" style={{ position: "absolute", top: 12, [row.lang === "en" ? "left" : "right"]: -19 }}><Icon name="bookmark" size={18} tone={color.accent} solid /></View>;
  if (row.unit) return (
    <View style={{ paddingHorizontal: 20, paddingTop: !row.cover ? 16 : above ? 0 : 48, opacity: dim ? 0.45 : 1 }}>
      {above?.cover && !row.cover && <View style={{ paddingTop: 32, paddingBottom: 24 }}><Rule star /></View>}
      <View style={around}>
        <Palette value={quiet ? lighter : color}><UnitText unit={row.unit} {...hands} shown={page} scale={scale} onReveal={onReveal} {...(row.cover && { cover: above?.cover ? "under" : "title" })} /></Palette>
        {ribbon}
      </View>
      {children}
    </View>
  );
  const under = own ? row.title.roman || subtitleOf(row.section)?.text : "", lost = row.section.lostPages;
  // no line between a section and the first one inside it: they belong together
  const line = above && !(small && !above.unit);
  return (
    <View style={{ paddingHorizontal: 20, paddingTop: line ? 40 : small ? 8 : 24, opacity: dim ? 0.45 : 1 }}>
      {line && <View style={{ paddingBottom: small ? 20 : 28 }}><Rule star={!small} /></View>}
      <View style={around}>
        <Words lines={heading} lang={row.lang} {...hands} header />
        {!!under && <T as="small" tone={color.soft} style={{ textAlign: "right" }}>{under}</T>}
        {ribbon}
      </View>
      {children}
      {lost.length > 0 && <T as="small" tone={color.soft} style={{ paddingTop: 12 }}>{`${lost.length === 1 ? `Page ${lost[0]}` : `Pages ${lost[0]}–${lost.at(-1)}`} could not be read as text. The printed book has ${lost.length === 1 ? "it" : "them"}.`}</T>}
    </View>
  );
}
