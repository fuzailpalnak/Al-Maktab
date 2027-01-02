import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import Animated, { FadeIn, FadeInDown } from "react-native-reanimated";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Store } from "../../src/data/store.ts";
import { useStore, useStored } from "../../src/data/use.tsx";
import { breaksOf, historyOf, isSection, kindsOf, locate, marksOf, notesAt, type Note, type Row } from "../../src/study/model.ts";
import { fromShamela, verseOfKey } from "../../src/study/said.ts";
import { AWAY, count, textName } from "../../src/study/names.ts";
import { LinkText } from "../../src/ui/link-text.tsx";
import { Loading } from "../../src/ui/loading.tsx";
import { NoteRow, UNDER_FIELD, Undo } from "../../src/ui/note-row.tsx";
import { Button, Header, Icon, Slip, T } from "../../src/ui/parts.tsx";
import { booksOf } from "../../src/ui/read-notes.tsx";
import { MentionedNote, Source } from "../../src/ui/said-card.tsx";
import { SameText } from "../../src/ui/same-text.tsx";
import { Screen } from "../../src/ui/screen.tsx";
import { color, nightPage, PAGE, script, type Page } from "../../src/ui/theme.ts";
import { touch } from "../../src/ui/touch.ts";
import { UnitText, Words, type Line, type Look } from "../../src/ui/unit-text.tsx";

const NO_WORDS: string[] = [];

/** A text as one book prints it, with the notes on it. */
interface Part { target: string; row: Row | null; notes: Note[]; /** Written elsewhere, where this text was mentioned */ mentions: Note[]; /** A person put it with the one this page is about */ own: boolean }
interface Found { parts: Part[]; /** One that may be the same, and waits for an answer */ question: Part | null; page: Page; names: Map<number, string> }
/** `rows` are the texts found before: opening their books again after every change would take long. */
async function find(s: Store, key: string, rows: Map<string, Row | null>): Promise<Found> {
  const part = async (target: string, own: boolean): Promise<Part> => {
    if (!rows.get(target)) rows.set(target, await s.textOf(target));
    return { target, own, row: rows.get(target)!, notes: await s.notesOn(target), mentions: await s.notesMentioning(target) };
  };
  const links = await s.linkedNotes(key), parts = [await part(key, false)];
  for (const l of links) if (l.verdict === "same") parts.push(await part(l.key, l.own));
  let question: Part | null = null;
  if (parts[0]!.notes.length + parts[0]!.mentions.length) for (const l of links) if (l.verdict === "ask" && !question) { const p = await part(l.key, false); if (p.row) question = p; }
  return { parts, question, page: { ...PAGE, ...(await s.recall<Partial<Page>>("page")) }, names: await s.bookNames() };
}

/** One text or title and every note ever taken on it, also where another book has it in other words. */
export default function TextPage() {
  const { key } = useLocalSearchParams<{ key: string }>(), rows = useRef(new Map<string, Row | null>());
  const found = useStored((s) => find(s, key, rows.current), [key]);
  return <Screen wash="plain">{found ? <About key={key} target={key} {...found} /> : <Loading />}</Screen>;
}

/** What was just done, and how to take it back. */
interface Told { other: string; same: boolean; text: string; /** The answer there was before */ before: boolean | null }

function About({ target, parts, question, page, names }: { target: string } & Found) {
  const store = useStore(), insets = useSafeAreaInsets(), unit = parts[0]!.row?.unit ?? null, called = { quran: "Verse", hadith: "Hadith", saying: "Saying" }[parts[0]!.mentions[0]?.said?.kind ?? "saying"];
  const [deleted, setDeleted] = useState<string | null>(null), [told, setTold] = useState<Told | null>(null), [picking, setPicking] = useState(false);
  useEffect(() => { if (!deleted) return; const t = setTimeout(() => setDeleted(null), 7000); return () => clearTimeout(t); }, [deleted]);
  useEffect(() => { if (!told) return; const t = setTimeout(() => setTold(null), 7000); return () => clearTimeout(t); }, [told]);
  const [done, setDone] = useState<{ other: string; same: boolean } | null>(null); // gone from the page at once, so that it cannot be pressed twice
  const answer = async (other: string, same: boolean, text: string) => {
    setDeleted(null); setDone({ other, same });
    try { setTold({ other, same, text, before: await store.answer(target, other, same) }); } catch (e) { console.error(e); setDone(null); }
  };
  const undo = () => { if (told) void store.answer(target, told.other, told.before); setTold(null); setDone(null); };
  const onDeleted = useCallback((id: string) => { setTold(null); setDeleted(id); }, []);
  const close = useCallback(() => setPicking(false), []);
  if (picking) return <LinkText without={parts.map((p) => p.target)} onClose={close} onPick={(other) => { setPicking(false); void answer(other, true, "Linked. Their notes stand together now."); }} />;
  const asked = question && done?.other !== question.target ? question : null;
  return (
    <View style={{ flex: 1 }}>
      <Header title={fromShamela(target) ? called : unit ? textName(unit, kindsOf(unit)) : isSection(target) ? "Title" : "Text"} />
      <KeyboardAwareScrollView bottomOffset={UNDER_FIELD} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: Math.max(insets.bottom, 16) + 88 }}>
        {parts.filter((p) => !(done && !done.same && done.other === p.target)).map((p, i) => (
          <OneText key={p.target} {...p} page={page} names={names} first={!i} onDeleted={onDeleted} onUnlink={() => void answer(p.target, false, "Unlinked. Each text has its own notes again.")} />
        ))}
        {asked && parts[0]!.row && <SameText key={asked.target} row={asked.row!} than={parts[0]!.row.words} book={names.get(booksOf([...asked.notes, ...asked.mentions])[0] ?? 0) ?? AWAY}
          onAnswer={(same) => void answer(asked.target, same, same ? "Linked. Their notes stand together now." : "Kept apart. You will not be asked again.")} />}
        {parts[0]!.notes.length + parts[0]!.mentions.length > 0 && <Button look="bare" icon="link" style={{ alignSelf: "flex-start", height: 56, marginTop: 8, paddingHorizontal: 0 }} onPress={() => setPicking(true)}>Link another text</Button>}
      </KeyboardAwareScrollView>
      {told && (
        <Animated.View key={`${told.other}${told.same}`} entering={FadeInDown.duration(240)} accessibilityLiveRegion="polite" style={{ position: "absolute", left: 20, right: 20, bottom: Math.max(insets.bottom, 16) + 8, flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingVertical: 6, paddingLeft: 20, paddingRight: 8, borderRadius: 28, backgroundColor: color.ink }}>
          <T as="small" tone={color.onInk} style={{ flex: 1 }}>{told.text}</T>
          <Button look="bare" tone={nightPage.accent} onPress={undo}>Undo</Button>
        </Animated.View>
      )}
      {deleted && <View style={{ borderTopWidth: 1, borderTopColor: color.line, backgroundColor: color.card, paddingBottom: insets.bottom }}><Undo id={deleted} onDone={() => setDeleted(null)} /></View>}
    </View>
  );
}

interface OneTextProps extends Part { page: Page; names: Map<number, string>; /** The one this page is about; the others are linked with it */ first: boolean; onDeleted: (id: string) => void; onUnlink: () => void }
/** The text in its own wording, under the name of its book, and its notes. A tap on a noted word leaves only the notes on that word. */
function OneText({ target, row: fresh, notes, mentions, own, page, names, first, onDeleted, onUnlink }: OneTextProps) {
  const router = useRouter();
  const [row] = useState(fresh), unit = row?.unit ?? null, words = row?.words ?? NO_WORDS, lang = row?.lang ?? "ar"; // stays as it is while its notes are edited
  const [word, setWord] = useState<number | null>(null), [begins] = useState(notes[0]?.heading ?? "");
  // the notes on the word that was tapped; all of them when there are none left on it
  const on = word === null ? [] : notesAt(notes, words, word), one = on.length > 0, shown = one ? on : notes;
  const lit = one ? locate(on[0]!, words) : null;
  const look = useMemo<Look>(() => ({ noted: marksOf(notes, words).words, breaks: breaksOf(notes, words), whole: false, lit, studying: true }), [notes, words, lit?.from, lit?.to]);
  const tap = useCallback((w: number) => { touch.tick(); setWord((now) => (now === w ? null : w)); }, []);
  const heading = useMemo<Line[]>(() => (row && !unit ? [{ text: row.title.script?.text ?? row.title.roman, bold: true, tone: color.ink, size: lang === "ur" ? 21 : lang === "ar" ? 27 : 20 }] : []), [row, unit, lang]);
  const text = (
    <View key="text">
      {unit ? <UnitText unit={unit} look={look} onTap={tap} shown={page} scale={(page.size + (first ? 2 : -3)) / PAGE.size} /> : row ? <Words lines={heading} lang={lang} look={look} onTap={tap} header />
        : <Text style={[script(lang, 25), { color: color.ink }]}>{begins}</Text>}
      {one ? (
        <Animated.View key="one" entering={FadeIn.duration(200)} style={{ flexDirection: "row", alignItems: "center", marginTop: 16, minHeight: 56, paddingLeft: 16, paddingRight: 6, borderRadius: 28, backgroundColor: color.accentTint }}>
          <T as="smallStrong" tone={color.accent} style={{ flex: 1 }} accessibilityLiveRegion="polite">{`${count(on.length, "note")} on ${lit && lit.to > lit.from ? "these words" : "this word"}`}</T>
          <Button look="light" onPress={() => setWord(null)}>{notes.length === 1 ? "Back to the text" : `All ${count(notes.length, "note")}`}</Button>
        </Animated.View>
       ) : !notes.length && !mentions.length && <T tone={color.soft} style={{ paddingTop: 24 }}>There are no notes left on this text.</T>}
    </View>
  );
  // the book noted in last comes first, as in the list; the text stands under the first, and the others print the same
  const books = booksOf(notes), source = mentions[0]?.said?.text, again = !first && !books.length && !!verseOfKey(target); // a verse is the same everywhere: once is enough
  return (
    <View testID="text" style={{ paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: color.line }}>
      {!books.length && !again && text}
      {!books.length && !!source && fromShamela(target) && <View style={{ paddingTop: 8, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: color.line }}>
        <T as="smallStrong" name>{source.name}</T><Source author={source.author} ref_={source.ref} /><T as="small" tone={color.soft}>Text from Shamela</T></View>}
      {books.map((id, i) => {
        const here = shown.filter((n) => n.bookId === id), places = [...new Map(here.flatMap((n) => (n.place && !isSection(target) ? [[n.place.key, n.place] as const] : []))).values()];
        return (i === 0 || here.length > 0) && (
          <View key={id} style={i > 0 && { marginTop: 8, borderTopWidth: 1, borderTopColor: color.line }}>
            <Pressable accessibilityRole="button" accessibilityLabel={names.has(id) ? `See it in ${names.get(id)}` : AWAY} disabled={!names.has(id)} onPress={() => router.push(`/read/${id}?study=1&at=${encodeURIComponent(target)}`)}
              style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, paddingTop: 4, opacity: pressed ? 0.6 : 1 })}>
              <Slip book={id} /><T as="smallStrong" name style={{ flex: 1 }}>{names.get(id) ?? AWAY}</T>{own && !i && <T as="small" tone={color.soft}>Linked by you</T>}{names.has(id) && <Icon name="next" size={18} />}
            </Pressable>
            {places.map((p) => <View key={p.key} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 24 }}><T as="small" tone={color.soft}>Section</T><Text numberOfLines={1} style={[script(p.lang, p.lang === "ur" ? 14 : p.lang === "ar" ? 18 : 15), { flex: 1, color: color.soft, textAlign: "left" }]}>{p.title}</Text></View>)}
            {i === 0 && text}
            {historyOf(here, words, word).map((g) => (
              <View key={g.quote || "whole"} style={{ paddingTop: 8, paddingBottom: 4 }}>
                {g.quote ? <Text accessibilityRole="header" style={[script(lang, lang === "ar" ? 21 : 17), { color: color.accent, textAlign: "left" }]}>{g.quote}</Text>
                  : <T as="smallStrong" tone={color.accent} accessibilityRole="header">{isSection(target) ? "On the whole section" : "On the whole text"}</T>}
                {g.notes.map((n) => <NoteRow key={n.id} note={n} onDeleted={onDeleted} />)}
              </View>
            ))}
          </View>
        );
      })}
      {mentions.map((n) => (
        <View key={n.id} style={{ paddingTop: 16, ...(books.length > 0 && { marginTop: 8, borderTopWidth: 1, borderTopColor: color.line }) }}>
          <MentionedNote note={n} book={names.get(n.bookId)} open><NoteRow note={n} onDeleted={onDeleted} /></MentionedNote>
        </View>
      ))}
      {!first && !again && <Button look="bare" style={{ alignSelf: "flex-end", paddingHorizontal: 0 }} label={`Unlink ${names.get(books[0] ?? 0) ?? source?.name ?? "this text"}`} onPress={onUnlink}>Unlink</Button>}
    </View>
  );
}
