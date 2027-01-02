import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import Animated, { FadeInRight, ZoomIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Store } from "../../src/data/store.ts";
import { useStore } from "../../src/data/use.tsx";
import { historyOf, isReference, mentionsIn, rowsOf, targetOf, type Note, type Row } from "../../src/study/model.ts";
import { count, inDays, nounOf, onDay, plainTitle, verseName } from "../../src/study/names.ts";
import { after, ANSWERS, dayOf, type Answer, type Memory } from "../../src/study/schedule.ts";
import { Loading } from "../../src/ui/loading.tsx";
import { MentionedNote, SaidCard, saidBy } from "../../src/ui/said-card.tsx";
import { Elsewhere } from "../../src/ui/read-notes.tsx";
import { touch } from "../../src/ui/touch.ts";
import { NoteLine } from "../../src/ui/note-line.tsx";
import { NoteMeta } from "../../src/ui/note-meta.tsx";
import { Button, Icon, IconButton, Panel, PointStar, Rise, Rubric, Star, T } from "../../src/ui/parts.tsx";
import { LightBar, Screen } from "../../src/ui/screen.tsx";
import { color, script } from "../../src/ui/theme.ts";

interface Card { bookId: number; row: Row; notes: Note[]; memory: Memory | null; practice: boolean; book: string; /** Of all books, for notes from another one */ names: Map<number, string> }
/** The texts of a round with their notes, as they are when it begins. */
async function deal(store: Store, bookId: number | null): Promise<Card[]> {
  const texts = await store.round(bookId), names = await store.bookNames(), books = new Map<number, { rows: Map<string, Row>; notes: Note[]; name: string }>();
  for (const id of new Set(texts.map((t) => t.bookId))) {
    const book = (await store.book(id, texts.filter((t) => t.bookId === id).map((t) => t.target)))!, rows = new Map<string, Row>();
    for (const row of rowsOf(book)) if (!rows.has(targetOf(row))) rows.set(targetOf(row), row);
    books.set(id, { rows, notes: await store.notesForBook(id), name: plainTitle(book.title, book.name) });
  }
  return texts.map(({ target, bookId: id, memory, practice }) => { const b = books.get(id)!; return { bookId: id, memory, practice, row: b.rows.get(target)!, notes: b.notes.filter((n) => n.target === target), book: b.name, names }; });
}

/** How things stood before an answer, for "Undo". */
interface Step { queue: number[]; came: Map<number, Memory>; /** The text whose schedule that answer changed */ asked: number | null }

/**
 * One round: recall each text first, then compare with the notes. The first answer says when the text comes back;
 * what was forgotten is asked again at the end of the round, and that is only practice.
 */
export default function Revise() {
  const { id } = useLocalSearchParams<{ id: string }>(), store = useStore(), router = useRouter(), insets = useSafeAreaInsets();
  const [cards, setCards] = useState<Card[]>(), [queue, setQueue] = useState<number[]>([]), [turn, setTurn] = useState(0), [shown, setShown] = useState(false);
  const [came, setCame] = useState(new Map<number, Memory>()), [past, setPast] = useState<Step[]>([]);
  useEffect(() => { void deal(store, id === "all" ? null : Number(id)).then((all) => { setCards(all); setQueue([...all.keys()]); }); }, [store, id]);
  useEffect(() => () => store.changed(), [store]); // once, at the end: every change is backed up, and that wakes the server
  const leave = () => (router.canGoBack() ? router.back() : router.replace("/revise"));
  if (!cards) return <Screen wash="plain"><Loading>Choosing your texts…</Loading></Screen>;
  const at = queue[0] ?? -1, card = cards[at], known = cards.length - queue.length;
  if (!card) return cards.length ? <Done texts={cards.length} came={[...came.values()]} onDone={leave} /> : (
    <Screen wash="plain">
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 32, gap: 16 }}>
        <PointStar size={160} lit={0} /><T as="title">Nothing to revise yet</T><T tone={color.soft} style={{ textAlign: "center" }}>Texts you take notes on will be waiting here.</T>
        <Button big onPress={leave}>Back</Button>
      </View>
    </Screen>
  );
  const practice = card.practice || came.has(at), target = targetOf(card.row);
  const go = (again: boolean, asked: number | null) => {
    setPast([...past, { queue, came, asked }]); setQueue([...queue.slice(1), ...(again ? [at] : [])]); setTurn(turn + 1); setShown(false);
  };
  const answer = (said: Answer) => {
    const memory = after(card.memory, said, Date.now());
    void store.review(target, memory, said);
    setCame(new Map(came).set(at, memory)); go(said === "forgot", at);
  };
  const undo = () => {
    const last = past.at(-1)!;
    if (last.asked !== null) { const was = cards[last.asked]!; void store.review(targetOf(was.row), was.memory, null); }
    setQueue(last.queue); setCame(last.came); setPast(past.slice(0, -1)); setTurn(turn + 1); setShown(true);
  };
  const { row } = card, others = card.notes.filter((n) => isReference(n, card.bookId, row.section.key) && !n.mentionedAt), { title, lang } = row;
  const verse = row.unit && verseName(row.unit);
  const progress = `${known} of ${cards.length} known`;
  return (
    <Screen wash="plain">
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 16 }}>
        <IconButton icon="close" label="Stop revising" onPress={leave} />
        {past.length > 0 && <Button look="bare" onPress={undo}>Undo</Button>}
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
            : historyOf(card.notes.filter((n) => !isReference(n, card.bookId, row.section.key)), row.words, null).flatMap((g) => g.notes.map((n, i) => ({ n, quote: i ? "" : g.quote, whole: !i && !g.quote }))).map(({ n, quote, whole }, i) => (
              <Rise key={n.id} after={Math.min(i, 5) * 70} style={{ paddingHorizontal: 4, paddingTop: 20 }}>
                {whole && <T as="smallStrong" tone={color.accent}>{`On the whole ${nounOf(row.unit)}`}</T>}
                <NoteLine body={n.body} quote={quote} lang={lang} over={n.said && <SaidCard said={n.said} label={saidBy(n.said, n.teachers)} />}><NoteMeta note={n} /></NoteLine>
              </Rise>
            ))}
          {shown && others.length > 0 && <View style={{ paddingTop: 20 }}><Elsewhere notes={others} row={row} bookId={card.bookId} names={card.names} /></View>}
          {shown && mentionsIn(card.notes).map((n) => <View key={`${n.id}m`} style={{ paddingHorizontal: 4, paddingTop: 20 }}><MentionedNote note={n} book={card.names.get(n.bookId)} /></View>)}
          {shown && <Button look="bare" icon="book" style={{ alignSelf: "flex-start", marginTop: 12, marginLeft: -4 }} onPress={() => router.push(`/read/${card.bookId}?study=1&at=${encodeURIComponent(targetOf(row))}`)}>See it in the book</Button>}
        </Animated.View>
      </ScrollView>
      <View style={{ flexDirection: "row", gap: shown && !practice ? 8 : 12, paddingHorizontal: 20, paddingTop: 12, paddingBottom: Math.max(insets.bottom, 20) }}>
        {shown && practice && <><Button big style={{ flex: 1 }} onPress={() => go(true, null)}>Ask me again</Button><Button look="main" big style={{ flex: 1 }} onPress={() => go(false, null)}>I know it now</Button></>}
        {shown && !practice && <Answers memory={card.memory} onAnswer={answer} />}
        {!shown && <Button look="main" big style={{ flex: 1 }} onPress={() => setShown(true)}>Show my notes</Button>}
      </View>
    </Screen>
  );
}

const SAID: Record<Answer, string> = { forgot: "Forgot", effort: "With effort", knew: "I knew it" };
/** Three answers, each with when the text comes back after it. */
function Answers({ memory, onAnswer }: { memory: Memory | null; onAnswer: (said: Answer) => void }) {
  const now = Date.now();
  return ANSWERS.map((said) => {
    const main = said === "knew", when = inDays(after(memory, said, now).dueDay - dayOf(now));
    return (
      <Pressable key={said} accessibilityRole="button" accessibilityLabel={`${SAID[said]}. Comes back: ${when}`} onPress={() => { touch.tick(); onAnswer(said); }}
        style={({ pressed }) => ({ flex: 1, height: 68, borderRadius: 28, alignItems: "center", justifyContent: "center", backgroundColor: main ? color.accent : color.button, opacity: pressed ? 0.8 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] })}>
        <T as="strong" tone={main ? color.onAccent : color.ink} numberOfLines={1} adjustsFontSizeToFit>{SAID[said]}</T><T as="small" tone={main ? color.onAccent : color.soft}>{when}</T>
      </Pressable>
    );
  });
}

/** When the texts of this round come back: the soonest stands for all. */
function backOf(came: Memory[], now: number): string {
  if (!came.length) return "";
  const day = Math.min(...came.map((m) => m.dueDay)), many = came.filter((m) => m.dueDay === day).length;
  return ` ${many === 1 && came.length === 1 ? "It comes back" : many === came.length ? "They come back" : many === 1 ? "The first comes back" : `The first ${many} come back`} ${onDay(day, dayOf(now))}.`;
}
function Done({ texts, came, onDone }: { texts: number; came: Memory[]; onDone: () => void }) {
  const insets = useSafeAreaInsets();
  useEffect(() => touch.kept(), []);
  return (
    <View style={{ flex: 1, backgroundColor: color.accent }}>
      <LightBar /><Rubric />
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24 }}>
        <Animated.View entering={ZoomIn.springify().damping(14)}><Star size={208} fill={color.paper}><Icon name="check" size={88} tone={color.accent} /></Star></Animated.View>
        <Rise after={250}><T as="hero" tone={color.onAccent} style={{ textAlign: "center", paddingTop: 40 }} accessibilityRole="header">Revision complete</T></Rise>
        <Rise after={330}><T tone={color.onAccent} style={{ textAlign: "center", paddingTop: 8 }}>{`You revised ${count(texts, "text")}.${backOf(came, Date.now())}\n\nMay Allah put barakah in your knowledge.`}</T></Rise>
      </View>
      <View style={{ width: "100%", maxWidth: 640, alignSelf: "center", paddingHorizontal: 24, paddingBottom: Math.max(insets.bottom, 24) }}><Button look="light" big onPress={onDone}>Done</Button></View>
    </View>
  );
}
