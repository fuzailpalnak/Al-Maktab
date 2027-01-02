import { useRouter } from "expo-router";
import { memo, useEffect, useState } from "react";
import { FlatList, Pressable, Text, View } from "react-native";
import type { NotedText } from "../../src/data/store.ts";
import { useStored } from "../../src/data/use.tsx";
import type { Note } from "../../src/study/model.ts";
import { KINDS } from "../../src/study/said.ts";
import { AWAY, count, when } from "../../src/study/names.ts";
import { Loading } from "../../src/ui/loading.tsx";
import { Button, Icon, Rise, rowStyle, Slip, Star, T } from "../../src/ui/parts.tsx";
import { Screen } from "../../src/ui/screen.tsx";
import { SearchField } from "../../src/ui/search-field.tsx";
import { useTakeNotes } from "../../src/ui/take-notes.tsx";
import { color, script } from "../../src/ui/theme.ts";

/** Every text and title with notes, once, with the books it was noted in. A search is this same list, only shorter. */
export default function Notes() {
  const [typed, setTyped] = useState(""), [query, setQuery] = useState("");
  useEffect(() => { const t = setTimeout(() => setQuery(typed.trim()), 150); return () => clearTimeout(t); }, [typed]);
  const found = useStored(async (s) => ({ query, texts: await s.notedTexts(query), open: await s.toChoose() }), [query]), router = useRouter();
  if (!found) return <Screen wash="pattern"><Loading /></Screen>;
  if (!found.texts.length && !found.query && !typed) return <NoNotes />;
  return (
    <Screen wash="pattern">
      <T as="hero" accessibilityRole="header" style={{ paddingHorizontal: 24, paddingTop: 16 }}>Notes</T>
      <View style={{ paddingTop: 16 }}><SearchField typed={typed} busy={found.query !== typed.trim()} onType={setTyped} /></View>
      <FlatList data={found.texts} keyExtractor={(t) => t.target} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 72 }}
        ListHeaderComponent={found.open.length && !found.query ? <ToChoose notes={found.open} onOpen={() => router.push(`/choose/${found.open[0]!.id}`)} /> : undefined}
        ListEmptyComponent={<View accessibilityLiveRegion="polite" style={{ alignItems: "center", paddingTop: 56 }}>
          <T as="title" style={{ textAlign: "center" }}>No notes found</T>
          <T tone={color.soft} style={{ textAlign: "center", paddingTop: 8, maxWidth: 280 }}>Try fewer letters, or another word from your note or its text.</T>
        </View>}
        renderItem={({ item }) => <TextRow text={item} />} />
    </Screen>
  );
}

/** Texts that were left open in a lesson. */
function ToChoose({ notes, onOpen }: { notes: Note[]; onOpen: () => void }) {
  const [first] = notes, one = KINDS[first!.said!.kind].one;
  return (
    <Pressable testID="to-choose" accessibilityRole="button" onPress={onOpen} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 14, marginVertical: 8, marginHorizontal: -4, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 20, backgroundColor: color.accentTint, opacity: pressed ? 0.6 : 1 })}>
      <Icon name="edit" tone={color.accent} />
      <View style={{ flex: 1 }}><T as="strong">{notes.length === 1 ? `A ${one} waits for your choice` : `${notes.length} texts wait for your choice`}</T><T as="small" tone={color.soft}>In the lesson you saved only your words. Choose the right text now.</T></View>
      <Icon name="next" size={18} />
    </Pressable>
  );
}

const TextRow = memo(function TextRow({ text: t }: { text: NotedText }) {
  const router = useRouter();
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push(`/text/${encodeURIComponent(t.target)}`)} style={({ pressed }) => ({ ...rowStyle, flexDirection: "column", alignItems: "stretch", gap: 0, paddingVertical: 14, opacity: pressed ? 0.6 : 1 })}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <T as="smallStrong" tone={color.accent} style={{ flexShrink: 1 }}>{t.name}</T>
        {t.asks && <View style={{ paddingHorizontal: 10, paddingVertical: 1, borderRadius: 12, backgroundColor: color.accentTint }}><T as="smallStrong" tone={color.accent}>Same as another?</T></View>}
        <T as="small" tone={color.soft} style={{ flex: 1, textAlign: "right" }}>{when(t.at)}</T>
      </View>
      <Text numberOfLines={2} style={[script(t.lang, t.lang === "ar" ? 21 : t.lang === "ur" ? 16 : 15), { color: color.ink }]}>{t.text}</Text>
      {t.books.map((b) => (
        <View key={b.bookId} style={{ flexDirection: "row", gap: 12, paddingTop: 12 }}>
          <View style={{ paddingTop: 1 }}><Slip book={b.bookId} /></View>
          <View style={{ flex: 1, gap: 2 }}>
            <T as="smallStrong" name>{b.name ?? AWAY}</T>
            {b.said && <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><Icon name="link" size={14} tone={color.refer} /><T as="small" tone={color.refer}>Reference: the teacher mentioned it in this book</T></View>}
            {!!b.note && <T numberOfLines={2}>{b.note}</T>}
            {b.notes > 1 && <T as="small" tone={color.soft}>{`and ${count(b.notes - 1, "more note")}`}</T>}
          </View>
        </View>
      ))}
    </Pressable>
  );
});

/** Nothing here yet: what will come, and the way to the first note. */
function NoNotes() {
  const takeNotes = useTakeNotes(), next = useStored((s) => s.resume(), []);
  return (
    <Screen wash="pattern">
      <T as="hero" accessibilityRole="header" style={{ paddingHorizontal: 24, paddingTop: 16 }}>Notes</T>
      <Rise style={{ flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 32, paddingBottom: 48 }}>
        <Star size={96} fill={color.accent}><Icon name="note" size={36} tone={color.onAccent} /></Star>
        <T as="title" style={{ textAlign: "center", paddingTop: 28 }}>Your notes will meet here</T>
        <T tone={color.soft} style={{ textAlign: "center", paddingTop: 8, paddingBottom: 24 }}>Take a note on a verse, a hadith, a saying or a title. When you meet that text again in another book, all its notes are here together.</T>
        {next && <Button look="main" big style={{ alignSelf: "stretch" }} onPress={() => takeNotes(next.book.id)}>Take notes</Button>}
      </Rise>
    </Screen>
  );
}
