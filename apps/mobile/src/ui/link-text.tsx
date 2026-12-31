import { useEffect, useState } from "react";
import { BackHandler, FlatList, Platform, Pressable, Text, View } from "react-native";
import { useStored } from "../data/use.tsx";
import { AWAY } from "../study/names.ts";
import { Loading } from "./loading.tsx";
import { IconButton, rowStyle, T } from "./parts.tsx";
import { SearchField } from "./search-field.tsx";
import { color, script } from "./theme.ts";

/** Chooses, among all texts with notes, one that belongs with another: also two that share no word. */
export function LinkText({ without, onPick, onClose }: { /** Itself, and those it stands together with already */ without: string[]; onPick: (target: string) => void; onClose: () => void }) {
  const [typed, setTyped] = useState(""), [query, setQuery] = useState("");
  useEffect(() => { const t = setTimeout(() => setQuery(typed.trim()), 150); return () => clearTimeout(t); }, [typed]);
  useEffect(() => {
    if (Platform.OS === "web") return; // a browser has no such button
    const back = BackHandler.addEventListener("hardwareBackPress", () => { onClose(); return true; });
    return () => back.remove();
  }, [onClose]);
  const found = useStored(async (s) => ({ query, texts: await s.notedTexts(query, true) }), [query]), texts = found?.texts.filter((t) => !without.includes(t.target));
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12 }}>
        <IconButton icon="back" label="Back to the text" onPress={onClose} />
        <T as="title" accessibilityRole="header" style={{ flex: 1, fontSize: 24, lineHeight: 28 }}>Which text belongs with it?</T>
      </View>
      <SearchField typed={typed} busy={!!found && found.query !== typed.trim()} onType={setTyped} />
      {!texts ? <Loading /> : <FlatList data={texts} keyExtractor={(t) => t.target} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 48 }}
        ListEmptyComponent={<T tone={color.soft} style={{ paddingTop: 24 }}>{found!.query ? "No note has these words." : "There is no other text with notes yet."}</T>}
        renderItem={({ item: t }) => (
          <Pressable testID="choice" accessibilityRole="button" onPress={() => onPick(t.target)} style={({ pressed }) => ({ ...rowStyle, flexDirection: "column", alignItems: "stretch", gap: 2, paddingVertical: 12, opacity: pressed ? 0.6 : 1 })}>
            <Text numberOfLines={2} style={[script(t.lang, t.lang === "ar" ? 21 : t.lang === "ur" ? 16 : 15), { color: color.ink }]}>{t.text}</Text>
            <T numberOfLines={2}>{t.books[0]!.note}</T>
            {t.books.map((b) => <T key={b.bookId} as="small" name tone={color.soft} numberOfLines={1}>{b.name ?? AWAY}</T>)}
          </Pressable>
        )} />}
    </View>
  );
}
