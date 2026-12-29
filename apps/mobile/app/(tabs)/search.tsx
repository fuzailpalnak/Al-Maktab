import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, SectionList, Text, TextInput, View } from "react-native";
import type { Passage } from "../../src/data/store.ts";
import { useStore, useStored } from "../../src/data/use.tsx";
import type { Note } from "../../src/study/model.ts";
import { plainTitle, stamp, under } from "../../src/study/names.ts";
import { Loading } from "../../src/ui/loading.tsx";
import { Button, Icon, IconButton, inputStyle, T } from "../../src/ui/parts.tsx";
import { Screen } from "../../src/ui/screen.tsx";
import { useTakeNotes } from "../../src/ui/take-notes.tsx";
import { color, script } from "../../src/ui/theme.ts";

type Hit = { key: string; note: Note; text?: undefined } | { key: string; text: Passage; note?: undefined };
const arabic = /\p{Script=Arabic}/u;

/** Every note, and every text of the books on this phone, by a word of either. */
export default function Search() {
  const router = useRouter(), takeNotes = useTakeNotes(), store = useStore();
  const [typed, setTyped] = useState(""), [query, setQuery] = useState("");
  useEffect(() => { const t = setTimeout(() => setQuery(typed.trim()), 150); return () => clearTimeout(t); }, [typed]);
  const found = useStored(async (s) => ({ query, notes: await (query ? s.search(query) : s.latest()), texts: await s.find(query) }), [query]);
  const before = useStored((s) => s.recall<string[]>("searched"), []);
  const names = useStored(async (s) => new Map((await s.shelf()).map((b) => [b.id, plainTitle(b.title, b.name)])), []);
  const searching = !!typed.trim() && found?.query !== typed.trim();
  const open = ({ note: n, text: t }: Hit) => {
    if (query) void store.remember("searched", [query, ...(before ?? []).filter((w) => w !== query)].slice(0, 5)).then(() => store.changed());
    if (n) router.push(`/read/${n.bookId}?study=1&at=${encodeURIComponent(n.target)}`); else takeNotes(t.bookId, { at: t.row });
  };
  const sections = [
    { title: found?.query ? "In my notes" : "Latest notes", data: (found?.notes ?? []).map((note): Hit => ({ key: note.id, note })) },
    { title: "In my books", data: (found?.texts ?? []).map((text): Hit => ({ key: `${text.bookId}/${text.row}`, text })) },
  ].filter((s) => s.data.length);
  return (
    <Screen wash="plain">
      <T as="hero" style={{ paddingHorizontal: 24, paddingTop: 16, paddingBottom: 16 }} accessibilityRole="header">Search</T>
      <View style={{ marginHorizontal: 20, justifyContent: "center" }}>
        <TextInput style={[inputStyle, { paddingHorizontal: 48, backgroundColor: color.card, boxShadow: "0 8px 24px rgba(90,40,24,0.1)" }]} value={typed} onChangeText={setTyped} placeholder="A word, in Arabic or your own" placeholderTextColor={color.soft} accessibilityLabel="Search my notes and books" autoCorrect={false} />
        <View style={{ position: "absolute", left: 18, pointerEvents: "none" }}>{searching ? <ActivityIndicator size="small" color={color.accent} /> : <Icon name="search" />}</View>
        {!!typed && <IconButton icon="close" label="Clear" fill="transparent" tone={color.soft} style={{ position: "absolute", right: 6 }} onPress={() => setTyped("")} />}
      </View>
      <SectionList sections={sections} keyExtractor={(h) => h.key} keyboardShouldPersistTaps="handled" stickySectionHeadersEnabled={false} contentContainerStyle={{ paddingHorizontal: 24, paddingTop: 8, paddingBottom: 72 }}
        ListHeaderComponent={!typed && before?.length ? <View style={{ paddingTop: 12 }}>
          <T as="smallStrong" tone={color.soft}>Searched before</T>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, paddingVertical: 8 }}>{before.map((w) => <Button key={w} onPress={() => setTyped(w)}>{w}</Button>)}</View>
        </View> : undefined}
        ListEmptyComponent={!found ? <Loading /> : <T tone={color.soft} style={{ paddingTop: 16 }}>{found.query ? "Nothing has these words, in your notes or your books. Try fewer letters." : "Your notes will be listed here."}</T>}
        renderSectionHeader={({ section }) => <T as="smallStrong" tone={color.soft} style={{ paddingTop: 16 }}>{section.title}</T>}
        renderItem={({ item }) => {
          const { note: n, text: t } = item;
          const line = n ? n.quote || n.heading : t.text, tone = n ? color.accent : color.ink;
          return (
            <Pressable accessibilityRole="button" onPress={() => open(item)} style={{ paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: color.line, gap: 2 }}>
              {arabic.test(line) ? <Text numberOfLines={1} style={[script(t?.lang === "ur" ? "ur" : "ar", t?.lang === "ur" ? 16 : 20), { color: tone }, n && { textAlign: "left" }]}>{line}</Text> : <T as="smallStrong" tone={tone} numberOfLines={2}>{line}</T>}
              {n && <T numberOfLines={4}>{n.body}</T>}
              <T as="small" tone={color.soft}>{n ? `${under(n.teachers)}, ${names?.get(n.bookId) ?? ""}\n${stamp(n.createdAt)}` : names?.get(t.bookId) ?? ""}</T>
            </Pressable>
          );
        }} />
    </Screen>
  );
}
