import type { Book } from "@almaktab/contracts";
import { fold } from "@almaktab/reading";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { FlatList, TextInput, View } from "react-native";
import { allBooks, studyBook } from "../src/data/api.ts";
import { useStore, useStored } from "../src/data/use.tsx";
import { plainTitle } from "../src/study/names.ts";
import { Button, Header, inputStyle, rowStyle, Spine, T } from "../src/ui/parts.tsx";
import { Screen } from "../src/ui/screen.tsx";
import { color } from "../src/ui/theme.ts";

export default function Library() {
  const store = useStore(), router = useRouter();
  const mine = useStored((s) => s.shelf(), []);
  const [books, setBooks] = useState<Book[]>();
  const [error, setError] = useState("");
  const [getting, setGetting] = useState<number>();
  const [typed, setTyped] = useState("");
  const load = useCallback(async () => {
    setError("");
    try {
      const list = await allBooks();
      setBooks(list);
      await store.remember("library", list);
    } catch (e) {
      setBooks(await store.recall<Book[]>("library") ?? undefined); // the last list seen
      setError((e as Error).message);
    }
  }, [store]);
  useEffect(() => void load(), [load]);
  const add = async (id: number) => {
    setGetting(id);
    setError("");
    try {
      await store.saveBook(await studyBook(id));
    } catch (e) {
      setError((e as Error).message);
    }
    setGetting(undefined);
  };
  const shown = useMemo(() => {
    const words = fold(typed).split(" ").filter(Boolean);
    return (books ?? []).filter((b) => { const all = fold([b.title.ur, b.title.ar, b.title.roman, b.name, b.author].join(" ")); return words.every((w) => all.includes(w)); });
  }, [books, typed]);
  const have = new Set(mine?.map((b) => b.id));
  return (
    <Screen>
      <Header title="Library" />
      <View style={{ paddingHorizontal: 20, paddingBottom: 8 }}>
        <TextInput style={[inputStyle, { height: 48 }]} placeholder="Find a book" placeholderTextColor={color.soft} value={typed} onChangeText={setTyped} accessibilityLabel="Find a book" autoCorrect={false} />
      </View>
      {!!error && <View style={{ ...rowStyle, borderBottomWidth: 0, paddingHorizontal: 20, backgroundColor: color.sunk, minHeight: 56 }}>
        <T as="small" style={{ flex: 1 }}>{error}</T><Button look="bare" onPress={() => void load()}>Try again</Button>
      </View>}
      <FlatList data={shown} keyExtractor={(b) => String(b.id)} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 32 }}
        ListEmptyComponent={<T tone={color.soft} style={{ paddingTop: 24 }}>{books ? "No book has that name." : error ? "" : "Opening the library…"}</T>}
        renderItem={({ item: b }) => (
          <View style={{ ...rowStyle, minHeight: 92 }}>
            <Spine id={b.id} />
            <View style={{ flex: 1 }}>
              <T as="strong" numberOfLines={2}>{plainTitle(b.title, b.name)}</T>
              <T as="small" tone={color.soft}>{[b.author, `${b.pageCount} pages`].filter(Boolean).join(", ")}</T>
            </View>
            {have.has(b.id) ? <Button look="bare" onPress={() => router.replace(`/book/${b.id}`)}>Open</Button>
              : <Button look="tint" disabled={getting !== undefined} onPress={() => void add(b.id)}>{getting === b.id ? "Adding…" : "Add"}</Button>}
          </View>
        )} />
    </Screen>
  );
}
