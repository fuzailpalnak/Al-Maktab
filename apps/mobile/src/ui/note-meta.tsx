import { Pressable, View } from "react-native";
import type { Note } from "../study/model.ts";
import { stamp, under } from "../study/names.ts";
import { Icon, Slips, T } from "./parts.tsx";
import { TeacherStars } from "./teachers.tsx";
import { useColor } from "./theme.ts";

interface Props { note: Pick<Note, "teachers" | "createdAt" | "bookId">; /** Its name */ book?: string | undefined; /** The teachers can be changed: only then the name has an arrow */ onTeachers?: () => void }
/** Under every note: who it was learned from, the day and time it was written, and its book where notes of many stand together. */
export function NoteMeta({ note, book, onTeachers }: Props) {
  const color = useColor(), names = under(note.teachers);
  const lines = <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}><TeacherStars names={note.teachers} size={28} /><View style={{ flex: 1, gap: 2 }}>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}><T as="smallStrong" style={{ flexShrink: 1 }}>{names}</T>{onTeachers && <Icon name="down" size={14} />}</View>
    <T as="small" tone={color.soft}>{stamp(note.createdAt)}</T>
  </View></View>;
  return (
    <View style={{ paddingTop: 8, gap: 6 }}>
      {onTeachers ? <Pressable accessibilityRole="button" accessibilityLabel={`${names}. Change or add a teacher`} onPress={onTeachers} style={({ pressed }) => ({ minHeight: 44, justifyContent: "center", opacity: pressed ? 0.6 : 1 })}>{lines}</Pressable> : lines}
      {!!book && <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><Slips books={[note.bookId]} /><T as="small" tone={color.soft} numberOfLines={1} style={{ flex: 1 }}>{book}</T></View>}
    </View>
  );
}
