import type { Book, Title } from "@almaktab/contracts";
import { fold } from "@almaktab/reading";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Text, TextInput, View } from "react-native";
import { allBooks, studyBook } from "../src/data/api.ts";
import { useShamela, useStore, useStored } from "../src/data/use.tsx";
import { count, plainTitle } from "../src/study/names.ts";
import { isShamela, type Found } from "../src/study/shamela.ts";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { FadeIn, SlideInDown } from "react-native-reanimated";
import { AskProfessor } from "../src/ui/ask-professor.tsx";
import { Loading, StarSpinner } from "../src/ui/loading.tsx";
import { Button, Header, Icon, IconButton, inputStyle, rowStyle, sheet, Spine, Star, T } from "../src/ui/parts.tsx";
import { Screen } from "../src/ui/screen.tsx";
import { useTakeNotes } from "../src/ui/take-notes.tsx";
import { color, font, script } from "../src/ui/theme.ts";

/** A book of ours or of Shamela, as far as the list knows it. */
interface Listed { id: number; title: Title; name: string; about: string }
const listed = (b: Book): Listed => ({ id: b.id, title: b.title, name: b.name, about: [b.author, `${b.pageCount} pages`].filter(Boolean).join(", ") });
const ofShamela = ({ id, title }: Found): Listed => ({ id, title: { ur: null, ar: title, roman: null }, name: title, about: "" });

/** What Shamela says to the words typed. It lists its books by their Arabic names, and answers from three letters on. */
type Answer = "short" | "latin" | "searching" | { error: string } | { found: Listed[] };
function useShamelaBooks(typed: string): { answer: Answer | null; again: () => void } {
  const shamela = useShamela(), letters = fold(typed), [tries, setTries] = useState(0);
  const [got, setGot] = useState<{ typed: string; answer: Answer } | null>(null);
  const arabic = /\p{Script=Arabic}/u.test(typed), ask = arabic && letters.length > 2;
  useEffect(() => {
    if (!ask) return;
    let live = true;
    setGot(null);
    // not for every letter: a moment after the last one
    const soon = setTimeout(() => void shamela.search(typed).then((found): Answer => ({ found: found.map(ofShamela) }), (e: Error): Answer => ({ error: e.message })).then((answer) => { if (live) setGot({ typed, answer }); }), 500);
    return () => { live = false; clearTimeout(soon); };
  }, [shamela, typed, ask, tries]);
  return { answer: !letters ? null : letters.length < 3 ? "short" : !arabic ? "latin" : got?.typed === typed ? got.answer : "searching", again: () => setTries((n) => n + 1) };
}

/** Where books come from: our own library, and with words typed Shamela as well, in one list. */
export default function Library() {
  const store = useStore(), shamela = useShamela(), router = useRouter(), takeNotes = useTakeNotes(), insets = useSafeAreaInsets();
  const mine = useStored((s) => s.shelf(), []);
  const [books, setBooks] = useState<Book[]>();
  const [error, setError] = useState<{ message: string; again: () => void }>();
  const [fetching, setFetching] = useState(true);
  const [getting, setGetting] = useState<Listed>(), [far, setFar] = useState(0);
  const [got, setGot] = useState<Listed & { whole: boolean }>(); // the one added just now
  const [typed, setTyped] = useState("");
  const { answer, again } = useShamelaBooks(typed);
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
  /** This one book is fetched, now that it is wanted, and stays on the phone. One of Shamela comes from there straight to the phone. */
  const add = async (book: Listed) => {
    setGetting(book); setFar(0); setGot(undefined); setError(undefined);
    try {
      let whole = true;
      if (isShamela(book.id)) ({ whole } = await shamela.add(book.id, book.name, setFar)); else await store.saveBook(await studyBook(book.id));
      setGot({ ...book, whole });
    } catch (e) {
      setError({ message: (e as Error).message, again: () => void add(book) });
    }
    setGetting(undefined);
  };
  const own = useMemo(() => {
    const words = fold(typed).split(" ").filter(Boolean);
    return (books ?? []).filter((b) => { const all = fold([b.title.ur, b.title.ar, b.title.roman, b.name, b.author].join(" ")); return words.every((w) => all.includes(w)); }).map(listed);
  }, [books, typed]);
  const found = answer && typeof answer === "object" && "found" in answer ? answer.found : [];
  const shown: (Listed | "own" | "shamela")[] = answer ? [...(own.length ? ["own" as const, ...own] : []), "shamela", ...found] : own;
  const book = getting ?? got;
  const have = new Set(mine?.map((b) => b.id));
  const heading = (text: string, right = "") => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingTop: 20, paddingBottom: 4 }}>
      <T as="title" style={{ flex: 1, fontSize: 24, lineHeight: 28 }} accessibilityRole="header">{text}</T><T as="small" tone={color.soft}>{right}</T>
    </View>
  );
  return (
    <Screen>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Header title="Library" right={books && fetching && <ActivityIndicator accessibilityLabel="Looking for new books" size="small" color={color.accent} />} />
      <View style={{ paddingHorizontal: 20, paddingBottom: 8 }}>
        <TextInput style={[inputStyle, { height: 48, paddingRight: 52 }, /\p{Script=Arabic}/u.test(typed) && { fontFamily: font.arabic, fontSize: 18, textAlign: "right" }]} placeholder="Find a book, here or in Shamela" placeholderTextColor={color.soft} value={typed} onChangeText={setTyped} accessibilityLabel="Find a book, here or in Shamela" autoCorrect={false} />
        {!!typed && <IconButton icon="close" label="Clear" fill="transparent" tone={color.soft} style={{ position: "absolute", right: 22, top: 2 }} onPress={() => setTyped("")} />}
      </View>
      {!!error && <View style={{ ...rowStyle, borderBottomWidth: 0, paddingHorizontal: 20, backgroundColor: color.sunk, minHeight: 56 }}>
        <T as="small" style={{ flex: 1 }}>{error.message}</T><Button look="bare" onPress={error.again}>Try again</Button>
      </View>}
      <FlatList data={shown} keyExtractor={(b) => (typeof b === "string" ? b : String(b.id))} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 32 }}
        ListEmptyComponent={books || error ? <View /> : <Loading>Opening the library…</Loading>}
        renderItem={({ item: b }) => (b === "own" ? heading("In our library") : b === "shamela" ? (
          <View>{heading("In Shamela", found.length ? count(found.length, "book") : "")}<Says answer={answer!} onAgain={again} /></View>
        ) : (
          <View style={{ ...rowStyle, minHeight: isShamela(b.id) ? 84 : 92 }}>
            <Spine id={b.id} />
            {isShamela(b.id) ? <Text style={[script("ar", 20), { flex: 1, lineHeight: 32, color: color.ink }]}>{b.name}</Text> : <View style={{ flex: 1 }}>
              <T as="strong" name numberOfLines={2}>{plainTitle(b.title, b.name)}</T>
              <T as="small" tone={color.soft}>{b.about}</T>
            </View>}
            {have.has(b.id) ? <Button look="bare" icon="check" onPress={() => takeNotes(b.id, { replace: true })}>Open</Button>
              : getting?.id === b.id ? <ActivityIndicator accessibilityLabel="Adding" color={color.accent} style={{ width: 64 }} />
                : <Button look="tint" disabled={getting !== undefined} onPress={() => void add(b)}>Add</Button>}
          </View>
        ))} />
      {book && <Animated.View key={book.id} entering={SlideInDown.duration(300)} accessibilityLiveRegion="polite" style={[sheet, { padding: 20, paddingBottom: Math.max(insets.bottom, 20) }]}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          {got ? <Star size={40} fill={color.accent}><Icon name="check" size={18} tone={color.onAccent} /></Star> : <StarSpinner size={40} />}
          <View style={{ flex: 1 }}><T as="strong" name numberOfLines={2}>{plainTitle(book.title, book.name)}</T>
            <T as="small" tone={color.soft}>{!got ? (far ? `Getting this book, ${Math.floor(far * 100)}%…` : "Getting this book…") : got.whole ? "On your phone, ready without internet" : "A long book: each chapter comes when you open it"}</T></View>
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

/** What stands under the heading while there are no books of Shamela to show. */
function Says({ answer, onAgain }: { answer: Answer; onAgain: () => void }) {
  if (answer === "searching") return <Loading>Looking in Shamela…</Loading>;
  if (answer === "short") return <T tone={color.soft}>Type three letters or more.</T>;
  if (answer === "latin") return (
    <View style={{ alignItems: "center", gap: 8, paddingVertical: 32, paddingHorizontal: 12 }}>
      <Text accessibilityElementsHidden importantForAccessibility="no" style={[script("ar", 44), { color: color.accent }]}>ا ب ت</Text>
      <T as="title" style={{ textAlign: "center" }}>Type the name in Arabic</T>
      <T tone={color.soft} style={{ textAlign: "center" }}>Shamela knows its books by their Arabic names only.</T>
    </View>
  );
  if ("error" in answer) return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginTop: 8, paddingVertical: 12, paddingLeft: 20, paddingRight: 12, borderRadius: 28, backgroundColor: color.sunk }}>
      <T as="small" style={{ flex: 1 }}>{answer.error}</T><Button look="bare" tone={color.accent} onPress={onAgain}>Try again</Button>
    </View>
  );
  return answer.found.length ? null : <T tone={color.soft} style={{ paddingTop: 8 }}>No book there has that name. Try fewer words.</T>;
}
