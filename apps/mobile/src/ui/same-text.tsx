import { Text, View } from "react-native";
import { beside } from "../study/links.ts";
import type { Row } from "../study/model.ts";
import { Button, T } from "./parts.tsx";
import { color, script } from "./theme.ts";

/** Longer than this, only the part is shown that the two share. */
const LONG = 40, AROUND = 4;
/** Two texts that share most of their words. Whether they are the same can only be told by reading: both answers look alike. */
export function SameText({ row, than, book, onAnswer }: { row: Row; /** The words of the text it is compared with */ than: string[]; book: string; onAnswer: (same: boolean) => void }) {
  const { same, from, to } = beside(row.words, than), long = row.words.length > LONG, first = long ? Math.max(0, from - AROUND) : 0, end = long ? Math.min(row.words.length, to + AROUND + 1) : row.words.length;
  return (
    <View testID="same" style={{ marginTop: 20, padding: 20, borderRadius: 24, backgroundColor: color.card, boxShadow: "0 8px 28px rgba(90,40,24,0.12)" }}>
      <T as="title" accessibilityRole="header" style={{ fontSize: 24, lineHeight: 28 }}>Is this the same text?</T>
      <T as="small" tone={color.soft} style={{ paddingTop: 4 }}>From <T as="small" name tone={color.ink}>{book}</T>{same.slice(first, end).includes(false) ? ". Other words are red." : "."}</T>
      <Text style={[script(row.lang, 23), { color: color.ink, paddingTop: 8, paddingBottom: 12 }]}>
        {first > 0 && "… "}{row.words.slice(first, end).map((w, i) => <Text key={i} style={!same[first + i] && { color: color.accent }}>{w} </Text>)}{end < row.words.length && "…"}
      </Text>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Button big style={{ flex: 1, paddingHorizontal: 8 }} onPress={() => onAnswer(false)}>No, different</Button>
        <Button big style={{ flex: 1, paddingHorizontal: 8 }} onPress={() => onAnswer(true)}>Yes, the same</Button>
      </View>
    </View>
  );
}
