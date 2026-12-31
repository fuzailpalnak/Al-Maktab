import { View } from "react-native";
import { historyOf, type Note, type Row } from "../study/model.ts";
import { nounOf } from "../study/names.ts";
import { NoteLine } from "./note-line.tsx";
import { NoteMeta } from "./note-meta.tsx";
import { Slip, T } from "./parts.tsx";
import { useColor } from "./theme.ts";

/** Notes on one text, only to be read: those on the same words together, under these words. */
export function ReadNotes({ notes, row }: { notes: Note[]; row: Row }) {
  const color = useColor();
  return historyOf(notes, row.words, null).flatMap((g) => g.notes.map((n, i) => (
    <View key={n.id} style={{ paddingTop: 16 }}>
      {!i && !g.quote && <T as="smallStrong" tone={color.accent}>{`On the whole ${nounOf(row.unit)}`}</T>}
      <NoteLine body={n.body} quote={i ? "" : g.quote} lang={row.lang}><NoteMeta note={n} /></NoteLine>
    </View>
  )));
}
/** The books that notes were written in, the one noted in last first. */
export function booksOf(notes: Note[]): number[] {
  return [...new Set([...notes].sort((a, b) => b.createdAt - a.createdAt).map((n) => n.bookId))];
}
/** Over notes that come from another book than the one that is open. */
export function FromBook({ id, name }: { id: number; name: string }) {
  return <View accessibilityRole="header" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><Slip book={id} /><T as="smallStrong" name style={{ flex: 1 }}>{name}</T></View>;
}
