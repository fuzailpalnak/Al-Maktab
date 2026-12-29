import { View } from "react-native";
import type { Note } from "../study/model.ts";
import { stamp, under } from "../study/names.ts";
import { Slips, T } from "./parts.tsx";
import { useColor } from "./theme.ts";

/** Under every note: who it was learned from, the day and time it was written, and its book where notes of many stand together. */
export function NoteMeta({ note, book }: { note: Pick<Note, "professor" | "createdAt" | "bookId">; /** Its name */ book?: string | undefined }) {
  const color = useColor();
  return (
    <View style={{ paddingTop: 6, gap: 2 }}>
      <T as="smallStrong">{under(note.professor)}</T>
      <T as="small" tone={color.soft}>{stamp(note.createdAt)}</T>
      {!!book && <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><Slips books={[note.bookId]} /><T as="small" tone={color.soft} numberOfLines={1} style={{ flex: 1 }}>{book}</T></View>}
    </View>
  );
}
