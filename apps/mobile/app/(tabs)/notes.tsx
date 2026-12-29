import { useRouter } from "expo-router";
import { memo, useState } from "react";
import { FlatList, Pressable, Text, View } from "react-native";
import type { NotedText } from "../../src/data/store.ts";
import { useStored } from "../../src/data/use.tsx";
import type { Kind } from "../../src/study/model.ts";
import { count, when } from "../../src/study/names.ts";
import { Loading } from "../../src/ui/loading.tsx";
import { Button, Icon, Rise, rowStyle, Slips, Star, T } from "../../src/ui/parts.tsx";
import { Screen } from "../../src/ui/screen.tsx";
import { color, script } from "../../src/ui/theme.ts";

const KINDS: { kind: Kind | null; label: string; none: string }[] = [
  { kind: null, label: "All", none: "" }, { kind: "quran", label: "Qur’an", none: "No notes on a verse yet." },
  { kind: "hadith", label: "Hadith", none: "No notes on a hadith yet." }, { kind: "saying", label: "Sayings", none: "No notes on a saying yet." },
];

/** Every text with notes, once, however many books print it. Titles are left out: only what a book says is listed. */
export default function Notes() {
  const [kind, setKind] = useState<Kind | null>(null);
  const texts = useStored((s) => s.notedTexts(), []);
  if (!texts) return <Screen wash="pattern"><Loading /></Screen>;
  if (!texts.length) return <NoNotes />;
  return (
    <Screen wash="pattern">
      <FlatList data={kind ? texts.filter((t) => t.kinds.includes(kind)) : texts} keyExtractor={(t) => t.target} contentContainerStyle={{ paddingHorizontal: 24, paddingTop: 16, paddingBottom: 72 }}
        ListHeaderComponent={<>
          <T as="hero" accessibilityRole="header">Notes</T>
          <T tone={color.soft} style={{ paddingTop: 4 }}>Each text once, with every note you took on it.</T>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, paddingTop: 20, paddingBottom: 8 }}>
            {KINDS.map((k) => <Button key={k.label} look={k.kind === kind ? "on" : "quiet"} onPress={() => setKind(k.kind)}>{k.label}</Button>)}
          </View>
        </>}
        ListEmptyComponent={<T tone={color.soft} style={{ paddingTop: 16 }}>{KINDS.find((k) => k.kind === kind)!.none}</T>}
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
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingTop: 6 }}>
        <Slips books={t.books} /><T as="small" tone={color.soft}>{`${count(t.notes, "note")}, ${count(t.books.length, "book")}`}</T>
      </View>
    </Pressable>
  );
});

/** Nothing here yet: what will come, and the way to the first note. */
function NoNotes() {
  const router = useRouter(), next = useStored((s) => s.resume(), []);
  return (
    <Screen wash="pattern">
      <T as="hero" accessibilityRole="header" style={{ paddingHorizontal: 24, paddingTop: 16 }}>Notes</T>
      <Rise style={{ flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 32, paddingBottom: 48 }}>
        <Star size={96} fill={color.accent}><Icon name="note" size={36} tone={color.onAccent} /></Star>
        <T as="title" style={{ textAlign: "center", paddingTop: 28 }}>Your notes will meet here</T>
        <T tone={color.soft} style={{ textAlign: "center", paddingTop: 8, paddingBottom: 24 }}>Take a note on a verse, a hadith or a saying. When you meet that text again in another book, all its notes are here together.</T>
        {next && <Button look="main" big style={{ alignSelf: "stretch" }} onPress={() => router.push(next.notebook ? `/read/${next.book.id}?notebook=${next.notebook.id}` : `/read/${next.book.id}?ask=1`)}>{next.notebook ? "Continue my notes" : "Start my notes"}</Button>}
      </Rise>
    </Screen>
  );
}
