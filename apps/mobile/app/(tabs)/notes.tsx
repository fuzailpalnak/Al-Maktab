import { useRouter } from "expo-router";
import { memo, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, Text, TextInput, View } from "react-native";
import type { NotedText } from "../../src/data/store.ts";
import { useStored } from "../../src/data/use.tsx";
import { AWAY, count, when } from "../../src/study/names.ts";
import { Loading } from "../../src/ui/loading.tsx";
import { Button, Icon, IconButton, inputStyle, Rise, rowStyle, Slip, Star, T } from "../../src/ui/parts.tsx";
import { Screen } from "../../src/ui/screen.tsx";
import { useTakeNotes } from "../../src/ui/take-notes.tsx";
import { color, script } from "../../src/ui/theme.ts";

/** Every text and title with notes, once, with the books it was noted in. A search is this same list, only shorter. */
export default function Notes() {
  const [typed, setTyped] = useState(""), [query, setQuery] = useState("");
  useEffect(() => { const t = setTimeout(() => setQuery(typed.trim()), 150); return () => clearTimeout(t); }, [typed]);
  const found = useStored(async (s) => ({ query, texts: await s.notedTexts(query) }), [query]);
  if (!found) return <Screen wash="pattern"><Loading /></Screen>;
  if (!found.texts.length && !found.query && !typed) return <NoNotes />;
  return (
    <Screen wash="pattern">
      <T as="hero" accessibilityRole="header" style={{ paddingHorizontal: 24, paddingTop: 16 }}>Notes</T>
      <View style={{ marginHorizontal: 20, marginTop: 16, marginBottom: 8, justifyContent: "center" }}>
        <TextInput style={[inputStyle, { paddingLeft: 48, paddingRight: 52, backgroundColor: color.card, boxShadow: "0 8px 24px rgba(90,40,24,0.1)" }]} value={typed} onChangeText={setTyped} placeholder="Search my notes" placeholderTextColor={color.soft} accessibilityLabel="Search my notes" autoCorrect={false} returnKeyType="search" />
        <View style={{ position: "absolute", left: 18, pointerEvents: "none" }}>{found.query !== typed.trim() ? <ActivityIndicator size="small" color={color.accent} /> : <Icon name="search" />}</View>
        {!!typed && <IconButton icon="close" label="Clear" fill="transparent" tone={color.soft} style={{ position: "absolute", right: 6 }} onPress={() => setTyped("")} />}
      </View>
      <FlatList data={found.texts} keyExtractor={(t) => t.target} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 72 }}
        ListEmptyComponent={<View accessibilityLiveRegion="polite" style={{ alignItems: "center", paddingTop: 56 }}>
          <T as="title" style={{ textAlign: "center" }}>No notes found</T>
          <T tone={color.soft} style={{ textAlign: "center", paddingTop: 8, maxWidth: 280 }}>Try fewer letters, or another word from your note or its text.</T>
        </View>}
        renderItem={({ item }) => <TextRow text={item} />} />
    </Screen>
  );
}

const TextRow = memo(function TextRow({ text: t }: { text: NotedText }) {
  const router = useRouter();
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push(`/text/${encodeURIComponent(t.target)}`)} style={({ pressed }) => ({ ...rowStyle, flexDirection: "column", alignItems: "stretch", gap: 0, paddingVertical: 14, opacity: pressed ? 0.6 : 1 })}>
      <View style={{ flexDirection: "row", gap: 12 }}>
        <T as="smallStrong" tone={color.accent} style={{ flex: 1 }}>{t.name}</T><T as="small" tone={color.soft}>{when(t.at)}</T>
      </View>
      <Text numberOfLines={2} style={[script(t.lang, t.lang === "ar" ? 21 : t.lang === "ur" ? 16 : 15), { color: color.ink }]}>{t.text}</Text>
      {t.books.map((b) => (
        <View key={b.bookId} style={{ flexDirection: "row", gap: 12, paddingTop: 12 }}>
          <View style={{ paddingTop: 1 }}><Slip book={b.bookId} /></View>
          <View style={{ flex: 1, gap: 2 }}>
            <T as="smallStrong" name>{b.name ?? AWAY}</T>
            <T numberOfLines={2}>{b.note}</T>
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
