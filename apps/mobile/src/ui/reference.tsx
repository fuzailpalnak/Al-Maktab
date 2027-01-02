import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { originOf, type Note } from "../study/model.ts";
import { AWAY } from "../study/names.ts";
import { Icon, Slip, T } from "./parts.tsx";
import { script, useColor } from "./theme.ts";
import { touch } from "./touch.ts";

const arabic = (text: string) => /\p{Script=Arabic}/u.test(text);
/** Its one word and sign, the same wherever a reference stands. */
export function ReferenceSign() {
  const color = useColor();
  return <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><Icon name="link" size={16} tone={color.refer} /><T as="smallStrong" tone={color.refer}>Reference</T></View>;
}

interface Props {
  /** Why it is here, ending in "in": the place follows */ why: string;
  /** One of the notes inside: all were written at the same place */ note: Note;
  /** The book it was written in; null when that is the one in hand, and only the section has to be said */ book: string | null;
  /** What it was written on there, when that is another text than the one it stands on here */ text?: string | undefined; quote?: string | undefined;
  /** A tap on the place opens it */ open?: boolean;
  /** It stands under a line that said already that it is a reference */ said?: boolean;
  /** What was written there */ children: ReactNode;
}
/** Notes that were taken somewhere else and stand here because the text is the same, or was mentioned there. Says so first, and where. */
export function Reference({ why, note, book, text, quote, open, said, children }: Props) {
  const color = useColor(), router = useRouter(), { place } = note, can = open && book !== AWAY;
  const where = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginTop: 8, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 14, backgroundColor: color.card }}>
      <View style={{ flex: 1, gap: 2 }}>
        {book !== null && <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><Slip book={note.bookId} /><T as="smallStrong" name style={{ flex: 1 }}>{book}</T></View>}
        {!!place && <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><T as="small" tone={color.soft}>Section</T><Text numberOfLines={2} style={[script(place.lang, place.lang === "ur" ? 14 : place.lang === "ar" ? 18 : 15), { flex: 1, color: color.ink, textAlign: "left" }]}>{place.title}</Text></View>}
        {!!text && text !== place?.title && <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><T as="small" tone={color.soft}>Text</T><Text numberOfLines={1} style={[script(arabic(text) ? "ar" : "en", arabic(text) ? 18 : 15), { flex: 1, color: color.ink, textAlign: "left" }]}>{text}</Text></View>}
        {!!quote && <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><T as="small" tone={color.soft}>Words</T><Text numberOfLines={1} style={[script(arabic(quote) ? "ar" : "en", arabic(quote) ? 18 : 15), { flex: 1, color: color.ink, textAlign: "left" }]}>{quote}</Text></View>}
      </View>
      {can && <Icon name="next" size={18} tone={color.refer} />}
    </View>
  );
  return (
    <View testID="reference" style={{ padding: 14, borderRadius: 20, borderLeftWidth: 4, borderLeftColor: color.refer, backgroundColor: color.referTint }}>
      {!said && <ReferenceSign />}
      <T as="small" style={{ paddingTop: said ? 0 : 4 }}>{why}</T>
      {can ? <Pressable accessibilityRole="button" accessibilityLabel={`Open the place it was written at${book ? `, in ${book}` : ""}`} onPress={() => { touch.tick(); router.push(`/read/${note.bookId}?study=1&at=${encodeURIComponent(originOf(note))}`); }} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>{where}</Pressable> : where}
      {children}
    </View>
  );
}
