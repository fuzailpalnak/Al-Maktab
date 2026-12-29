import type { Book } from "@almaktab/contracts";
import { fold } from "@almaktab/reading";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, TextInput, View } from "react-native";
import { allBooks, studyBook } from "../src/data/api.ts";
import { useStore, useStored } from "../src/data/use.tsx";
import { plainTitle } from "../src/study/names.ts";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { SlideInDown } from "react-native-reanimated";
import { AskProfessor } from "../src/ui/ask-professor.tsx";
import { Button, Header, Icon, IconButton, inputStyle, rowStyle, sheet, Spine, Star, T } from "../src/ui/parts.tsx";
import { Screen } from "../src/ui/screen.tsx";
import { color } from "../src/ui/theme.ts";

export default function Library() {
  const store = useStore(), router = useRouter(), insets = useSafeAreaInsets();
  const mine = useStored((s) => s.shelf(), []);
  const [books, setBooks] = useState<Book[]>();
  const [error, setError] = useState("");
  const [getting, setGetting] = useState<number>();
  const [got, setGot] = useState<Book>(); // the one added just now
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
  const add = async (book: Book) => {
    const { id } = book;
    setGetting(id); setGot(undefined);
    setError("");
    try {
      await store.saveBook(await studyBook(id));
      setGot(book);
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
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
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
            {have.has(b.id) ? <Button look="bare" icon="check" onPress={() => router.replace(`/read/${b.id}?ask=1&cover=1`)}>Open</Button>
              : getting === b.id ? <ActivityIndicator accessibilityLabel="Adding" color={color.accent} style={{ width: 64 }} />
                : <Button look="tint" disabled={getting !== undefined} onPress={() => void add(b)}>Add</Button>}
          </View>
        )} />
      {got && <Animated.View key={got.id} entering={SlideInDown.duration(300)} accessibilityLiveRegion="polite" style={[sheet, { padding: 20, paddingBottom: Math.max(insets.bottom, 20) }]}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <Star size={40} fill={color.accent}><Icon name="check" size={18} tone={color.onAccent} /></Star>
          <View style={{ flex: 1 }}><T as="strong" numberOfLines={2}>{plainTitle(got.title, got.name)}</T><T as="small" tone={color.soft}>On your phone, ready without internet</T></View>
          <IconButton icon="close" label="Not now" fill="transparent" tone={color.soft} style={{ marginRight: -12 }} onPress={() => setGot(undefined)} />
        </View>
        <T as="title" style={{ paddingTop: 20, paddingBottom: 16 }} accessibilityRole="header">Who is teaching you this book?</T>
        <AskProfessor onChoose={(p) => void store.start(got.id, p).then((n) => router.replace(`/read/${got.id}?notebook=${n}&cover=1`))} />
      </Animated.View>}
      </KeyboardAvoidingView>
    </Screen>
  );
}
