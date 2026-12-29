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
import Animated, { FadeIn, SlideInDown } from "react-native-reanimated";
import { AskProfessor } from "../src/ui/ask-professor.tsx";
import { Loading, StarSpinner } from "../src/ui/loading.tsx";
import { Button, Header, Icon, IconButton, inputStyle, rowStyle, sheet, Spine, Star, T } from "../src/ui/parts.tsx";
import { Screen } from "../src/ui/screen.tsx";
import { useTakeNotes } from "../src/ui/take-notes.tsx";
import { color } from "../src/ui/theme.ts";

export default function Library() {
  const store = useStore(), router = useRouter(), takeNotes = useTakeNotes(), insets = useSafeAreaInsets();
  const mine = useStored((s) => s.shelf(), []);
  const [books, setBooks] = useState<Book[]>();
  const [error, setError] = useState<{ message: string; again: () => void }>();
  const [fetching, setFetching] = useState(true);
  const [getting, setGetting] = useState<Book>();
  const [got, setGot] = useState<Book>(); // the one added just now
  const [typed, setTyped] = useState("");
  /** Only what the list shows is fetched, never the books. The last list is there at once, and the new one takes its place. */
  const load = useCallback(async () => {
    setError(undefined); setFetching(true);
    const last = await store.recall<Book[]>("library");
    if (last) setBooks((now) => now ?? last);
    try {
      const list = await allBooks();
      setBooks(list);
      await store.remember("library", list);
    } catch (e) {
      setError({ message: (e as Error).message, again: () => void load() });
    }
    setFetching(false);
  }, [store]);
  useEffect(() => void load(), [load]);
  /** This one book is fetched, now that it is wanted, and stays on the phone. */
  const add = async (book: Book) => {
    setGetting(book); setGot(undefined); setError(undefined);
    try {
      await store.saveBook(await studyBook(book.id));
      setGot(book);
    } catch (e) {
      setError({ message: (e as Error).message, again: () => void add(book) });
    }
    setGetting(undefined);
  };
  const shown = useMemo(() => {
    const words = fold(typed).split(" ").filter(Boolean);
    return (books ?? []).filter((b) => { const all = fold([b.title.ur, b.title.ar, b.title.roman, b.name, b.author].join(" ")); return words.every((w) => all.includes(w)); });
  }, [books, typed]);
  const book = getting ?? got;
  const have = new Set(mine?.map((b) => b.id));
  return (
    <Screen>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Header title="Library" right={books && fetching && <ActivityIndicator accessibilityLabel="Looking for new books" size="small" color={color.accent} />} />
      <View style={{ paddingHorizontal: 20, paddingBottom: 8 }}>
        <TextInput style={[inputStyle, { height: 48 }]} placeholder="Find a book" placeholderTextColor={color.soft} value={typed} onChangeText={setTyped} accessibilityLabel="Find a book" autoCorrect={false} />
      </View>
      {!!error && <View style={{ ...rowStyle, borderBottomWidth: 0, paddingHorizontal: 20, backgroundColor: color.sunk, minHeight: 56 }}>
        <T as="small" style={{ flex: 1 }}>{error.message}</T><Button look="bare" onPress={error.again}>Try again</Button>
      </View>}
      <FlatList data={shown} keyExtractor={(b) => String(b.id)} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 32 }}
        ListEmptyComponent={books ? <T tone={color.soft} style={{ paddingTop: 24 }}>No book has that name.</T> : error ? <View /> : <Loading>Opening the library…</Loading>}
        renderItem={({ item: b }) => (
          <View style={{ ...rowStyle, minHeight: 92 }}>
            <Spine id={b.id} />
            <View style={{ flex: 1 }}>
              <T as="strong" numberOfLines={2}>{plainTitle(b.title, b.name)}</T>
              <T as="small" tone={color.soft}>{[b.author, `${b.pageCount} pages`].filter(Boolean).join(", ")}</T>
            </View>
            {have.has(b.id) ? <Button look="bare" icon="check" onPress={() => takeNotes(b.id, { replace: true })}>Open</Button>
              : getting?.id === b.id ? <ActivityIndicator accessibilityLabel="Adding" color={color.accent} style={{ width: 64 }} />
                : <Button look="tint" disabled={getting !== undefined} onPress={() => void add(b)}>Add</Button>}
          </View>
        )} />
      {book && <Animated.View key={book.id} entering={SlideInDown.duration(300)} accessibilityLiveRegion="polite" style={[sheet, { padding: 20, paddingBottom: Math.max(insets.bottom, 20) }]}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          {got ? <Star size={40} fill={color.accent}><Icon name="check" size={18} tone={color.onAccent} /></Star> : <StarSpinner size={40} />}
          <View style={{ flex: 1 }}><T as="strong" numberOfLines={2}>{plainTitle(book.title, book.name)}</T><T as="small" tone={color.soft}>{got ? "On your phone, ready without internet" : "Getting this book…"}</T></View>
          {got && <IconButton icon="close" label="Not now" fill="transparent" tone={color.soft} style={{ marginRight: -12 }} onPress={() => setGot(undefined)} />}
        </View>
        {got && <Animated.View entering={FadeIn.duration(250)}>
          <T as="title" style={{ paddingTop: 20, paddingBottom: 16 }} accessibilityRole="header">I am studying this book under</T>
          <AskProfessor focus onChoose={(p) => store.start(got.id, p).then((n) => router.replace(`/read/${got.id}?notebook=${n}&cover=1`))} />
        </Animated.View>}
      </Animated.View>}
      </KeyboardAvoidingView>
    </Screen>
  );
}
