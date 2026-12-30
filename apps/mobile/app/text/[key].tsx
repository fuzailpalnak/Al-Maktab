import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useStored } from "../../src/data/use.tsx";
import { breaksOf, historyOf, isSection, kindsOf, locate, marksOf, notesAt, type Note, type Row } from "../../src/study/model.ts";
import { AWAY, count, plainTitle, textName } from "../../src/study/names.ts";
import { Loading } from "../../src/ui/loading.tsx";
import { NoteRow, Undo } from "../../src/ui/note-row.tsx";
import { Button, Header, Icon, Slip, T } from "../../src/ui/parts.tsx";
import { Screen } from "../../src/ui/screen.tsx";
import { color, PAGE, script, type Page } from "../../src/ui/theme.ts";
import { UnitText, Words, type Line, type Look } from "../../src/ui/unit-text.tsx";

const NO_WORDS: string[] = [];

/** One text or title and every note ever taken on it, book by book. */
export default function TextPage() {
  const { key } = useLocalSearchParams<{ key: string }>();
  const found = useStored(async (s) => ({
    row: await s.textOf(key), notes: await s.notesOn(key), page: { ...PAGE, ...(await s.recall<Partial<Page>>("page")) },
    names: new Map((await s.shelf()).map((b) => [b.id, plainTitle(b.title, b.name)])),
  }), [key]);
  return <Screen wash="plain">{found ? <About key={key} target={key} {...found} /> : <Loading />}</Screen>;
}

function About({ target, row: fresh, notes, page, names }: { target: string; row: Row | null; notes: Note[]; page: Page; names: Map<number, string> }) {
  const router = useRouter(), insets = useSafeAreaInsets();
  const [row] = useState(fresh), unit = row?.unit ?? null, words = row?.words ?? NO_WORDS, lang = row?.lang ?? "ar"; // stays as it is while its notes are edited
  const [word, setWord] = useState<number | null>(null), [deleted, setDeleted] = useState<string | null>(null);
  useEffect(() => { if (!deleted) return; const t = setTimeout(() => setDeleted(null), 7000); return () => clearTimeout(t); }, [deleted]);
  const [begins] = useState(notes[0]?.heading ?? "");

  // the notes on the word that was tapped; all of them when there are none left on it
  const on = word === null ? [] : notesAt(notes, words, word), one = on.length > 0, shown = one ? on : notes;
  const lit = one ? locate(on[0]!, words) : null;
  const look = useMemo<Look>(() => ({ noted: marksOf(notes, words).words, breaks: breaksOf(notes, words), whole: false, lit, strong: true, studying: true }), [notes, words, lit?.from, lit?.to]);
  const tap = useCallback((w: number) => setWord((now) => (now === w ? null : w)), []);
  const heading = useMemo<Line[]>(() => (row && !unit ? [{ text: row.title.script?.text ?? row.title.roman, bold: true, tone: color.ink, size: lang === "ur" ? 21 : lang === "ar" ? 27 : 20 }] : []), [row, unit, lang]);
  // the book noted in last comes first, as in the list
  const books = [...new Set([...shown].sort((a, b) => b.createdAt - a.createdAt).map((n) => n.bookId))];
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Header title={unit ? textName(unit, kindsOf(unit)) : isSection(target) ? "Title" : "Text"} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: Math.max(insets.bottom, 16) + 48 }}>
        {unit ? <UnitText unit={unit} look={look} onTap={tap} shown={page} scale={(page.size + 2) / PAGE.size} /> : row ? <Words lines={heading} lang={lang} look={look} onTap={tap} header />
          : <Text style={[script(lang, 25), { color: color.ink }]}>{begins}</Text>}

        {one ? (
          <Animated.View key="one" entering={FadeIn.duration(200)} style={{ flexDirection: "row", alignItems: "center", marginTop: 16, minHeight: 56, paddingLeft: 16, paddingRight: 6, borderRadius: 28, backgroundColor: color.accentTint }}>
            <T as="smallStrong" tone={color.accent} style={{ flex: 1 }} accessibilityLiveRegion="polite">{`${count(on.length, "note")} on ${lit && lit.to > lit.from ? "these words" : "this word"}`}</T>
            <Button look="light" onPress={() => setWord(null)}>{notes.length === 1 ? "Back to the text" : `All ${count(notes.length, "note")}`}</Button>
          </Animated.View>
        ) : !notes.length && <T tone={color.soft} style={{ paddingTop: 24 }}>There are no notes left on this text.</T>}

        {books.map((id) => (
          <View key={id} style={{ marginTop: 16, borderTopWidth: 1, borderTopColor: color.line }}>
            <Pressable accessibilityRole="button" accessibilityLabel={names.has(id) ? `See it in ${names.get(id)}` : AWAY} disabled={!names.has(id)} onPress={() => router.push(`/read/${id}?study=1&at=${encodeURIComponent(target)}`)}
              style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48, paddingTop: 4, opacity: pressed ? 0.6 : 1 })}>
              <Slip book={id} /><T as="smallStrong" name style={{ flex: 1 }}>{names.get(id) ?? AWAY}</T>{names.has(id) && <Icon name="next" size={18} />}
            </Pressable>
            <View style={{ paddingLeft: 24 }}>
              {historyOf(shown.filter((n) => n.bookId === id), words, word).map((g) => (
                <View key={g.quote || "whole"} style={{ paddingBottom: 8 }}>
                  {g.quote ? <Text accessibilityRole="header" style={[script(lang, lang === "ar" ? 23 : 17), { color: color.accent, textAlign: "left" }]}>{g.quote}</Text>
                    : <T as="smallStrong" tone={color.accent} accessibilityRole="header">{isSection(target) ? "On the whole section" : "On the whole text"}</T>}
                  {g.notes.map((n) => <NoteRow key={n.id} note={n} onDeleted={setDeleted} />)}
                </View>
              ))}
            </View>
          </View>
        ))}
      </ScrollView>
      {deleted && <View style={{ borderTopWidth: 1, borderTopColor: color.line, backgroundColor: color.card, paddingBottom: insets.bottom }}><Undo id={deleted} onDone={() => setDeleted(null)} /></View>}
    </KeyboardAvoidingView>
  );
}
