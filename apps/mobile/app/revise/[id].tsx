import { useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useStored } from "../../src/data/use.tsx";
import { byTarget, historyOf, rowsOf, targetOf } from "../../src/study/model.ts";
import { count, month, nounOf, plainTitle, titleOf } from "../../src/study/names.ts";
import { Button, Header, Icon, Panel, Star, T } from "../../src/ui/parts.tsx";
import { Screen } from "../../src/ui/screen.tsx";
import { color, script } from "../../src/ui/theme.ts";

/** Each noted text of a book: recall it first, then compare with the notes. */
export default function Revise() {
  const id = Number(useLocalSearchParams<{ id: string }>().id), router = useRouter(), insets = useSafeAreaInsets();
  const book = useStored((s) => s.book(id), [id]), notes = useStored((s) => s.notesForBook(id), [id]);
  const all = useMemo(() => {
    if (!book || !notes) return null;
    const on = byTarget(notes), seen = new Set<string>();
    return rowsOf(book).filter((r) => { const t = targetOf(r); return on.has(t) && !seen.has(t) && !!seen.add(t); }).map((row) => ({ row, notes: on.get(targetOf(row))! }));
  }, [book, notes]);
  const [again, setAgain] = useState<number[]>([]), [at, setAt] = useState(0), [shown, setShown] = useState(false), [knew, setKnew] = useState(0);
  if (!book || !all) return <Screen>{null}</Screen>;
  const order = [...all.keys(), ...again], card = all[order[at] ?? -1];
  const next = (known: boolean) => { if (known) setKnew(knew + 1); else setAgain([...again, order[at]!]); setAt(at + 1); setShown(false); };
  if (!card) return (
    <Screen>
      <Header />
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 32, gap: 16 }}>
        <Star size={112} fill={color.accent}><Icon name="check" size={44} tone="#FFFFFF" /></Star>
        <T as="hero" style={{ textAlign: "center" }}>{all.length ? "Revision complete" : "Nothing to revise yet"}</T>
        <T tone={color.soft} style={{ textAlign: "center" }}>{all.length ? `You recalled ${count(knew, "text")}. May Allah put barakah in your knowledge.` : "Texts you take notes on will be waiting here."}</T>
        <Button look="main" big onPress={() => (router.canGoBack() ? router.back() : router.replace(`/book/${id}`))}>Back to the book</Button>
        {all.length > 0 && <Button look="bare" onPress={() => { setAgain([]); setAt(0); setKnew(0); }}>Go through them again</Button>}
      </View>
    </Screen>
  );
  const { row } = card, title = titleOf(row.section.title), lang = row.unit?.lang ?? title.script?.lang ?? "en";
  return (
    <Screen>
      <Header title="Revise" sub={plainTitle(book.title, book.name)} right={<T as="small" tone={color.soft}>{at + 1} of {order.length}</T>}>
        <View style={{ height: 8, borderRadius: 4, backgroundColor: color.line, overflow: "hidden" }}><View style={{ height: 8, borderRadius: 4, backgroundColor: color.accent, width: `${(at / order.length) * 100}%` }} /></View>
      </Header>
      <ScrollView contentContainerStyle={{ padding: 12, paddingBottom: 24 }}>
        <Panel style={{ padding: 22 }}>
          {row.unit ? row.unit.lines.map((l, i) => <Text key={i} style={[script(lang, lang === "ar" ? 24 : 18), { color: l.quiet ? color.onDarkSoft : color.onDark }]}>{l.text}</Text>)
            : <Text style={[script(lang, 20, true), { color: color.onDark }]}>{title.script?.text ?? title.roman}</Text>}
        </Panel>
        <View style={{ paddingHorizontal: 8, paddingTop: 16 }}>
          {!shown ? <T tone={color.soft}>What did you learn about this? Say it to yourself, then check.</T>
            : historyOf(card.notes, row.words, null).map((g) => (
              <View key={g.notes[0]!.id} style={{ paddingBottom: 8 }}>
                {g.quote ? <Text style={[script(lang, 20), { color: color.accent }]}>{g.quote}</Text> : <T as="smallStrong" tone={color.accent}>{`On the whole ${nounOf(row.unit)}`}</T>}
                {g.notes.map((n) => <View key={n.id} style={{ paddingVertical: 6 }}><T>{n.body}</T><T as="small" tone={color.soft}>{n.professor}, {month(n.startedAt)}</T></View>)}
              </View>
            ))}
        </View>
      </ScrollView>
      <View style={{ flexDirection: "row", gap: 12, paddingHorizontal: 20, paddingTop: 12, paddingBottom: Math.max(insets.bottom, 20) }}>
        {shown ? <><Button big style={{ flex: 1 }} onPress={() => next(false)}>Ask me again</Button><Button look="main" big style={{ flex: 1 }} onPress={() => next(true)}>I knew it</Button></>
          : <Button look="main" big style={{ flex: 1 }} onPress={() => setShown(true)}>Show my notes</Button>}
      </View>
    </Screen>
  );
}
