import { useRecyclingState } from "@shopify/flash-list";
import { Pressable, View } from "react-native";
import type { Note, Row } from "../study/model.ts";
import { Icon, T } from "../ui/parts.tsx";
import { ReferenceSign } from "../ui/reference.tsx";
import { booksOf, Elsewhere } from "../ui/read-notes.tsx";
import { useColor } from "../ui/theme.ts";
import { Opened } from "../ui/unit-text.tsx";

/** One line under a text in a lesson: it was noted in another book too. Its notes open in place, as a footnote does, only to be read. */
export function AlsoNoted({ notes, row, bookId, names, onReveal }: { notes: Note[]; row: Row; /** The book in hand */ bookId: number; names: Map<number, string> | undefined; onReveal: (y: number, height: number) => void }) {
  const color = useColor(), rtl = row.lang !== "en", books = booksOf(notes);
  const [open, setOpen] = useRecyclingState(false, [row]);
  const [one, two] = books, side = rtl ? { borderRightWidth: 2, paddingRight: 12 } as const : { borderLeftWidth: 2, paddingLeft: 12 } as const;
  const name = (id: number) => (names?.has(id) ? <T as="smallStrong" name>{names.get(id)}</T> : "another book");
  return (
    <View style={{ marginTop: 12, borderColor: color.refer, ...side }}>
      <Pressable testID="also" accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44, opacity: pressed ? 0.6 : 1 })}>
        <View style={{ flex: 1, paddingVertical: 6 }}><ReferenceSign /><T as="small" tone={color.soft}>Also noted in {name(one!)}{two !== undefined && (books.length === 2 ? <> and {name(two)}</> : ` and ${books.length - 1} other books`)}</T></View>
        <Icon name={open ? "up" : "down"} size={16} />
      </Pressable>
      {open && <Opened onReveal={onReveal}><View style={{ paddingBottom: 12 }}>
        <Elsewhere notes={notes} row={row} bookId={bookId} names={names} said />
      </View></Opened>}
    </View>
  );
}
