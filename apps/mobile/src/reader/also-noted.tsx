import { useRecyclingState } from "@shopify/flash-list";
import { Pressable, View } from "react-native";
import type { Note, Row } from "../study/model.ts";
import { AWAY } from "../study/names.ts";
import { Icon, T } from "../ui/parts.tsx";
import { booksOf, FromBook, ReadNotes } from "../ui/read-notes.tsx";
import { useColor } from "../ui/theme.ts";
import { Opened } from "../ui/unit-text.tsx";

/** One line under a text in a lesson: it was noted in another book too. Its notes open in place, as a footnote does, only to be read. */
export function AlsoNoted({ notes, row, names, onReveal }: { notes: Note[]; row: Row; names: Map<number, string> | undefined; onReveal: (y: number, height: number) => void }) {
  const color = useColor(), rtl = row.lang !== "en", books = booksOf(notes), nameOf = (id: number) => names?.get(id) ?? AWAY;
  const [open, setOpen] = useRecyclingState(false, [row]);
  const [one, two] = books, side = rtl ? { borderRightWidth: 2, paddingRight: 12 } as const : { borderLeftWidth: 2, paddingLeft: 12 } as const;
  const name = (id: number) => (names?.has(id) ? <T as="smallStrong" name>{names.get(id)}</T> : "another book");
  return (
    <View style={{ marginTop: 12, borderColor: color.line, ...side }}>
      <Pressable testID="also" accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44, opacity: pressed ? 0.6 : 1 })}>
        <Icon name="note" size={18} tone={color.accent} />
        <T as="small" tone={color.soft} style={{ flex: 1 }}>Also noted in {name(one!)}{two !== undefined && (books.length === 2 ? <> and {name(two)}</> : ` and ${books.length - 1} other books`)}</T>
        <Icon name={open ? "up" : "down"} size={16} />
      </Pressable>
      {open && <Opened onReveal={onReveal}><View style={{ paddingBottom: 12 }}>
        {books.map((id, i) => (
          <View key={id} style={{ marginTop: i ? 20 : 0 }}>
            {books.length > 1 && <FromBook id={id} name={nameOf(id)} />}
            <View style={{ marginTop: books.length > 1 ? -4 : -12 }}><ReadNotes notes={notes.filter((n) => n.bookId === id)} row={row} /></View>
          </View>
        ))}
      </View></Opened>}
    </View>
  );
}
