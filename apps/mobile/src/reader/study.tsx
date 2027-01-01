import type { StudyBook } from "@almaktab/contracts";
import { FlashList } from "@shopify/flash-list";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import Animated, { FadeInDown, useAnimatedStyle, useDerivedValue, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Last } from "../data/store.ts";
import { useStore, useStored } from "../data/use.tsx";
import { breaksOf, byTarget, marksOf, mentionsIn, stopsOf, targetOf, type Note, type Row } from "../study/model.ts";
import { AWAY, count, plainTitle } from "../study/names.ts";
import { Button, Fade, IconButton, T } from "../ui/parts.tsx";
import { booksOf, FromBook, ReadNotes } from "../ui/read-notes.tsx";
import { PageSheet } from "../ui/page-sheet.tsx";
import { ReaderTop, type Open } from "../ui/reader-top.tsx";
import { Screen } from "../ui/screen.tsx";
import { useColor, type Page } from "../ui/theme.ts";
import type { Look } from "../ui/unit-text.tsx";
import { useBookList } from "./book-list.ts";
import { RowView } from "./row-view.tsx";

const NONE: Note[] = [];

interface Props { book: StudyBook; rows: Row[]; /** On its texts, from every book */ notes: Note[]; /** Only what this teacher taught */ only: string | null; start: string | null; page: Page; onPage: (page: Page) => void }
/** The book with its notes, only to be read: one text after the other, its notes right under it. */
export function Study({ book, rows, notes: all, only, start, page, onPage }: Props) {
  const color = useColor(), store = useStore(), router = useRouter(), insets = useSafeAreaInsets();
  const names = useStored((s) => s.bookNames(), []);
  const notes = useMemo(() => (only ? all.filter((n) => n.teachers.includes(only)) : all), [all, only]), several = useMemo(() => new Set(all.flatMap((n) => n.teachers)).size > 1, [all]);
  const on = useMemo(() => byTarget(notes), [notes]), stops = useMemo(() => stopsOf(rows, on), [rows, on]);
  // opened at a text without notes, or at none: the first that has some
  const [current, setCurrent] = useState(() => { const at = rows.findIndex((r) => r.key === start || targetOf(r) === start); return at >= 0 && on.has(targetOf(rows[at]!)) ? at : stops[0] ?? -1; });
  const [top, setTop] = useState<Open>(null), read = useSharedValue(0);
  const { props, goWithTitle, reveal } = useBookList(rows, rows[current]?.key ?? null, (_, bottom) => read.set(withTiming((bottom + 1) / rows.length)));

  const target = rows[current] && targetOf(rows[current]), nth = stops.findIndex((i) => targetOf(rows[i]!) === target), last = nth === stops.length - 1;
  useEffect(() => { if (target) void store.remember(`study:${book.id}`, target); }, [store, book.id, target]);
  useEffect(() => {
    // this is the book in hand now; where its lessons stopped stays as it was
    void store.recall<Last>("last").then((l) => (l?.bookId === book.id ? undefined : store.remember("last", { bookId: book.id } satisfies Last)));
    return () => store.changed();
  }, [store, book.id]);
  const open = useCallback((index: number) => { setTop(null); setCurrent(index); void goWithTitle(index, 80); }, [goWithTitle]);
  const toList = () => router.dismissTo(`/study/${book.id}`);
  const finish = () => { void store.remember(`study:${book.id}`, null).then(() => { store.changed(); toList(); }); };

  return (
    <Screen>
      <ReaderTop title={plainTitle(book.title, book.name)} about={only ? `Study, only ${only}` : several ? "Study, all teachers" : "Study"} read={read} open={top} onOpen={setTop} page={page} />
      <View style={{ flex: 1 }}>
        <FlashList {...props} extraData={{ on, current, page, color, names }}
          renderItem={({ item, index }) => <StudyRow row={item} index={index} above={rows[index - 1]} notes={on.get(targetOf(item)) ?? NONE} now={index === current} bookId={book.id} names={names} page={page} onOpen={open} onReveal={reveal} />} />
        <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, paddingTop: 44, paddingHorizontal: 20, paddingBottom: Math.max(insets.bottom, 16), pointerEvents: "box-none" }}>
          <Fade />
          {stops.length ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <IconButton icon="back" label="Previous text with notes" disabled={nth <= 0} style={{ width: 56, height: 56, borderRadius: 28 }} onPress={() => open(stops[nth - 1]!)} />
              <Pressable accessibilityRole="button" accessibilityLabel={`${nth + 1} of ${stops.length}. All texts with notes`} onPress={toList} style={({ pressed }) => ({ flex: 1, height: 56, alignItems: "center", justifyContent: "center", gap: 6, opacity: pressed ? 0.6 : 1 })}>
                <T as="strong">{`${nth + 1} of ${stops.length}`}</T><Far far={(nth + 1) / stops.length} />
              </Pressable>
              <Button look="main" big style={{ width: 128 }} {...(!last && { after: "next" })} onPress={() => (last ? finish() : open(stops[nth + 1]!))}>{last ? "Finish" : "Next"}</Button>
            </View>
          ) : <T tone={color.soft} style={{ textAlign: "center", paddingBottom: 12 }}>There are no notes in this book yet.</T>}
        </View>
      </View>
      {top && <PageSheet page={page} onPage={onPage} onClose={() => setTop(null)} />}
    </Screen>
  );
}

function Far({ far }: { far: number }) {
  const color = useColor(), at = useDerivedValue(() => withTiming(far, { duration: 300 }), [far]);
  const style = useAnimatedStyle(() => ({ width: `${at.get() * 100}%` }));
  return <View style={{ width: 96, height: 4, borderRadius: 2, overflow: "hidden", backgroundColor: color.line }}><Animated.View style={[{ height: 4, borderRadius: 2, backgroundColor: color.accent }, style]} /></View>;
}

interface StudyRowProps { row: Row; index: number; above: Row | undefined; notes: Note[]; now: boolean; bookId: number; names: Map<number, string> | undefined; page: Page; onOpen: (index: number) => void; onReveal: (y: number, height: number) => void }
function StudyRow({ row, index, above, notes, now, bookId, names, page, onOpen, onReveal }: StudyRowProps) {
  const color = useColor(), [own, others, mentions] = useMemo(() => [notes.filter((n) => n.bookId === bookId && !n.mentionedAt), notes.filter((n) => n.bookId !== bookId && !n.mentionedAt), mentionsIn(notes)], [notes, bookId]);
  const look = useMemo<Look>(() => ({ noted: marksOf(notes, row.words).words, breaks: breaksOf(notes, row.words), whole: false, lit: null, now, studying: true }), [notes, row, now]);
  const noted = notes.length > 0, tap = useCallback(() => { if (noted && !now) onOpen(index); }, [noted, now, onOpen, index]);
  return (
    <RowView row={row} above={above} page={page} look={look} onTap={tap} onReveal={onReveal} now={now} quiet={!now}>
      {noted && !now && <Button look="bare" icon="note" tone={color.accent} style={{ alignSelf: "flex-start", paddingHorizontal: 0 }} onPress={() => onOpen(index)}>{count(notes.length, "note")}</Button>}
      {now && noted && (
        <Animated.View entering={FadeInDown.duration(320)} style={{ marginTop: 8, borderRadius: 24, paddingHorizontal: 16, paddingBottom: 16, backgroundColor: color.card, boxShadow: "0 8px 28px rgba(90,40,24,0.12)" }}>
          <ReadNotes notes={own} row={row} />
          {booksOf(others).map((id, i) => (
            <View key={id} style={{ marginTop: 16, ...((own.length > 0 || i > 0) && { paddingTop: 16, borderTopWidth: 1, borderTopColor: color.line }) }}>
              <FromBook id={id} name={names?.get(id) ?? AWAY} />
              <View style={{ marginTop: -8 }}><ReadNotes notes={others.filter((n) => n.bookId === id)} row={row} /></View>
            </View>
          ))}
          {mentions.length > 0 && <View style={{ ...(mentions.length < notes.length && { marginTop: 16, borderTopWidth: 1, borderTopColor: color.line }) }}><ReadNotes notes={mentions} row={row} names={names} /></View>}
        </Animated.View>
      )}
    </RowView>
  );
}
