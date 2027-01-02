import { useRecyclingState } from "@shopify/flash-list";
import { Pressable, View } from "react-native";
import { isAlone } from "../study/names.ts";
import type { Note, Row } from "../study/model.ts";
import { nounOf } from "../study/names.ts";
import { Icon, T } from "../ui/parts.tsx";
import { ReferenceSign } from "../ui/reference.tsx";
import { MentionedNote } from "../ui/said-card.tsx";
import { useColor } from "../ui/theme.ts";
import { Opened } from "../ui/unit-text.tsx";

/** One line under a text in a lesson: a teacher mentioned it while explaining another one. Opens in place, only to be read. */
export function Mentioned({ notes, row, names, onReveal }: { notes: Note[]; row: Row; names: Map<number, string> | undefined; onReveal: (y: number, height: number) => void }) {
  const color = useColor(), rtl = row.lang !== "en", [open, setOpen] = useRecyclingState(false, [row]), one = row.unit?.verse ? "verse" : nounOf(row.unit);
  const side = rtl ? { borderRightWidth: 2, paddingRight: 12 } as const : { borderLeftWidth: 2, paddingLeft: 12 } as const;
  return (
    <View style={{ marginTop: 12, borderColor: color.refer, ...side }}>
      <Pressable testID="mentions" accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44, opacity: pressed ? 0.6 : 1 })}>
        <View style={{ flex: 1, paddingVertical: 6 }}><ReferenceSign /><T as="small" tone={color.soft}>{notes.every((n) => isAlone(n.teachers)) ? `You wrote about this ${one} elsewhere` : `Your teacher mentioned this ${one} elsewhere`}{notes.length > 1 ? `, ${notes.length} times` : ""}</T></View>
        <Icon name={open ? "up" : "down"} size={16} />
      </Pressable>
      {open && <Opened onReveal={onReveal}><View style={{ paddingBottom: 12, gap: 24 }}>{notes.map((n) => <MentionedNote key={n.id} note={n} book={names?.get(n.bookId)} said />)}</View></Opened>}
    </View>
  );
}
