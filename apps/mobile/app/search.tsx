import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { FlatList, Pressable, Text, TextInput, View } from "react-native";
import { useStored } from "../src/data/use.tsx";
import { month, plainTitle } from "../src/study/names.ts";
import { Header, inputStyle, T } from "../src/ui/parts.tsx";
import { Screen } from "../src/ui/screen.tsx";
import { color, script } from "../src/ui/theme.ts";

/** Every note in every book, by a word of the note or of the text it is on. */
export default function Search() {
  const router = useRouter();
  const [typed, setTyped] = useState(""), [query, setQuery] = useState("");
  useEffect(() => { const t = setTimeout(() => setQuery(typed), 150); return () => clearTimeout(t); }, [typed]);
  const found = useStored((s) => s.search(query), [query]);
  const names = useStored(async (s) => new Map((await s.shelf()).map((b) => [b.id, plainTitle(b.title, b.name)])), []);
  return (
    <Screen>
      <Header title="Search my notes" />
      <View style={{ paddingHorizontal: 20 }}>
        <TextInput autoFocus style={inputStyle} value={typed} onChangeText={setTyped} placeholder="A word, in Arabic or your own" placeholderTextColor={color.soft} accessibilityLabel="Search my notes" autoCorrect={false} />
      </View>
      <FlatList data={found ?? []} keyExtractor={(n) => n.id} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20 }}
        ListEmptyComponent={<T tone={color.soft}>{query.trim() ? "No note has these words." : "Harakat don't matter: ملة also finds مِلَّةً."}</T>}
        renderItem={({ item: n }) => {
          const line = n.quote || n.heading, arabic = /\p{Script=Arabic}/u.test(line);
          return (
            <Pressable accessibilityRole="button" onPress={() => router.push(`/read/${n.bookId}?at=${encodeURIComponent(n.target)}`)} style={{ paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: color.line, gap: 4 }}>
              {arabic ? <Text numberOfLines={1} style={[script("ar", 20), { color: color.accent }]}>{line}</Text> : <T as="smallStrong" tone={color.accent}>{line}</T>}
              <T numberOfLines={4}>{n.body}</T>
              <T as="small" tone={color.soft}>{n.professor}, {month(n.startedAt)}, {names?.get(n.bookId)}</T>
            </Pressable>
          );
        }} />
    </Screen>
  );
}
