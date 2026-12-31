import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import Animated, { FadeInRight, ZoomIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Store } from "../../src/data/store.ts";
import { useStore } from "../../src/data/use.tsx";
import { historyOf, rowsOf, targetOf, type Note, type Row } from "../../src/study/model.ts";
import { AWAY, count, nounOf, plainTitle, verseName } from "../../src/study/names.ts";
import { Loading } from "../../src/ui/loading.tsx";
import { NoteLine } from "../../src/ui/note-line.tsx";
import { NoteMeta } from "../../src/ui/note-meta.tsx";
import { Button, Icon, IconButton, Panel, PointStar, Rise, Rubric, Star, T } from "../../src/ui/parts.tsx";
import { LightBar, Screen } from "../../src/ui/screen.tsx";
import { color, script } from "../../src/ui/theme.ts";

interface Card { bookId: number; row: Row; notes: Note[]; book: string; /** Of all books, for notes from another one */ names: Map<number, string> }
/** The texts of a round with their notes, as they are when it begins. */
async function deal(store: Store, bookId: number | null): Promise<Card[]> {
  const texts = await store.round(bookId), names = await store.bookNames(), books = new Map<number, { rows: Map<string, Row>; notes: Note[]; name: string }>();
  for (const id of new Set(texts.map((t) => t.bookId))) {
    const book = (await store.book(id, texts.filter((t) => t.bookId === id).map((t) => t.target)))!, rows = new Map<string, Row>();
    for (const row of rowsOf(book)) if (!rows.has(targetOf(row))) rows.set(targetOf(row), row);
    books.set(id, { rows, notes: await store.notesForBook(id), name: plainTitle(book.title, book.name) });
  }
  return texts.map(({ target, bookId: id }) => { const b = books.get(id)!; return { bookId: id, row: b.rows.get(target)!, notes: b.notes.filter((n) => n.target === target), book: b.name, names }; });
}

/** One round: recall each text first, then compare with the notes. What was not known comes back at the end. */
export default function Revise() {
  const { id } = useLocalSearchParams<{ id: string }>(), store = useStore(), router = useRouter(), insets = useSafeAreaInsets();
  const [cards, setCards] = useState<Card[]>(), [queue, setQueue] = useState<number[]>([]), [turn, setTurn] = useState(0), [shown, setShown] = useState(false);
  useEffect(() => { void deal(store, id === "all" ? null : Number(id)).then((all) => { setCards(all); setQueue([...all.keys()]); }); }, [store, id]);
  const leave = () => (router.canGoBack() ? router.back() : router.replace("/revise"));
  if (!cards) return <Screen wash="plain"><Loading>Choosing your texts…</Loading></Screen>;
  const card = cards[queue[0] ?? -1], known = cards.length - queue.length;
  if (!card) return cards.length ? <Done known={known} onDone={leave} /> : (
    <Screen wash="plain">
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 32, gap: 16 }}>
        <PointStar size={160} lit={0} /><T as="title">Nothing to revise yet</T><T tone={color.soft} style={{ textAlign: "center" }}>Texts you take notes on will be waiting here.</T>
        <Button big onPress={leave}>Back</Button>
      </View>
    </Screen>
  );
  const next = (knew: boolean) => {
    if (knew) void store.remembered(targetOf(card.row));
    setQueue([...queue.slice(1), ...(knew ? [] : [queue[0]!])]); setTurn(turn + 1); setShown(false);
  };
  const { row } = card, { title, lang } = row;
  const verse = row.unit && verseName(row.unit);
  const progress = `${known} of ${cards.length} known`;
  return (
    <Screen wash="plain">
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 16 }}>
        <IconButton icon="close" label="Stop revising" onPress={leave} />
        <T as="small" tone={color.soft} style={{ flex: 1, textAlign: "right" }}>{progress}</T><PointStar size={48} lit={Math.round((known / cards.length) * 8)} label={progress} />
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }}>
        <Animated.View key={turn} entering={FadeInRight.duration(320)}>
          <Panel style={{ padding: 24 }}>
            <T as="small" tone={color.onDarkSoft} style={{ paddingBottom: 8 }}>{[card.book, verse].filter(Boolean).join(", ")}</T>
            {row.unit && !verse && !!title.script && <Text style={[script(title.script.lang, title.script.lang === "ur" ? 14 : 17), { color: color.onDarkSoft }]}>{title.script.text}</Text>}
            {row.unit ? row.unit.lines.map((l, i) => <Text key={i} style={[script(lang, lang === "ar" ? (l.quiet ? 20 : 25) : 18), { color: l.quiet ? color.onDarkSoft : color.onDark }]}>{l.text}</Text>)
              : <Text style={[script(lang, 20, true), { color: color.onDark }]}>{title.script?.text ?? title.roman}</Text>}
          </Panel>
          {!shown ? <T tone={color.soft} style={{ paddingHorizontal: 4, paddingTop: 24 }}>What did you learn about this? Say it to yourself, then check.</T>
            : historyOf(card.notes, row.words, null).flatMap((g) => g.notes.map((n, i) => ({ n, quote: i ? "" : g.quote, whole: !i && !g.quote }))).map(({ n, quote, whole }, i) => (
              <Rise key={n.id} after={Math.min(i, 5) * 70} style={{ paddingHorizontal: 4, paddingTop: 20 }}>
                {whole && <T as="smallStrong" tone={color.accent}>{`On the whole ${nounOf(row.unit)}`}</T>}
                <NoteLine body={n.body} quote={quote} lang={lang}><NoteMeta note={n} book={n.bookId === card.bookId ? undefined : card.names.get(n.bookId) ?? AWAY} /></NoteLine>
              </Rise>
            ))}
          {shown && <Button look="bare" icon="book" style={{ alignSelf: "flex-start", marginTop: 12, marginLeft: -4 }} onPress={() => router.push(`/read/${card.bookId}?study=1&at=${encodeURIComponent(targetOf(row))}`)}>See it in the book</Button>}
        </Animated.View>
      </ScrollView>
      <View style={{ flexDirection: "row", gap: 12, paddingHorizontal: 20, paddingTop: 12, paddingBottom: Math.max(insets.bottom, 20) }}>
        {shown ? <><Button big style={{ flex: 1 }} onPress={() => next(false)}>Ask me again</Button><Button look="main" big style={{ flex: 1 }} onPress={() => next(true)}>I knew it</Button></>
          : <Button look="main" big style={{ flex: 1 }} onPress={() => setShown(true)}>Show my notes</Button>}
      </View>
    </Screen>
  );
}

function Done({ known, onDone }: { known: number; onDone: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: color.accent }}>
      <LightBar /><Rubric />
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24 }}>
        <Animated.View entering={ZoomIn.springify().damping(14)}><Star size={208} fill={color.paper}><Icon name="check" size={88} tone={color.accent} /></Star></Animated.View>
        <Rise after={250}><T as="hero" tone={color.onAccent} style={{ textAlign: "center", paddingTop: 40 }} accessibilityRole="header">Revision complete</T></Rise>
        <Rise after={330}><T tone={color.onAccent} style={{ textAlign: "center", paddingTop: 8 }}>{`You remembered ${count(known, "text")}.\nMay Allah put barakah in your knowledge.`}</T></Rise>
      </View>
      <View style={{ width: "100%", maxWidth: 640, alignSelf: "center", paddingHorizontal: 24, paddingBottom: Math.max(insets.bottom, 24) }}><Button look="light" big onPress={onDone}>Done</Button></View>
    </View>
  );
}
