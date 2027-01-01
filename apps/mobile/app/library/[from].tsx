import type { Book, Title } from "@almaktab/contracts";
import { fold } from "@almaktab/reading";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { ActivityIndicator, FlatList, Text, TextInput, View } from "react-native";
import { allBooks, studyBook } from "../../src/data/api.ts";
import { useShamela, useStore, useStored } from "../../src/data/use.tsx";
import { plainTitle } from "../../src/study/names.ts";
import type { Found } from "../../src/study/shamela.ts";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { FadeIn, SlideInDown } from "react-native-reanimated";
import { AskProfessor } from "../../src/ui/ask-professor.tsx";
import { Loading, StarSpinner } from "../../src/ui/loading.tsx";
import { LIBRARIES, type From } from "../../src/ui/libraries.ts";
import { Button, Icon, IconButton, inputStyle, Pattern, rowStyle, sheet, Spine, Star, Surface, T } from "../../src/ui/parts.tsx";
import { LightBar, Screen } from "../../src/ui/screen.tsx";
import { replace, useTakeNotes } from "../../src/ui/take-notes.tsx";
import { color, font, script } from "../../src/ui/theme.ts";

/** Height of the line with the author, the same before it is there: the list must not move under a finger. */
const AUTHOR = 26;
/** A book of ours or of Shamela, as far as the list knows it. */
interface Listed { id: number; title: Title; name: string; about: string; /** Of a book of Shamela: undefined while it is on its way, null when it is not known */ author?: string | null }
const listed = (b: Book): Listed => ({ id: b.id, title: b.title, name: b.name, about: [b.author, `${b.pageCount} pages`].filter(Boolean).join(", ") });
const ofShamela = ({ id, title, author }: Found): Listed => ({ id, title: { ur: null, ar: title, roman: null }, name: title, about: "", author });

/** What Shamela says to the words typed. It lists its books by their Arabic names, and answers from three letters on. */
type Answer = "short" | "none" | "searching" | { error: string } | { found: Listed[] };
function useShamelaBooks(typed: string): { answer: Answer; again: () => void } {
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
  // the names stand there at once, and the authors come after them
  const found = got?.typed === typed && typeof got.answer === "object" && "found" in got.answer ? got.answer.found : null, ids = found?.filter((b) => b.author === undefined).map((b) => b.id).join();
  useEffect(() => {
    if (!ids) return;
    return shamela.authors(ids.split(",").map(Number), (id, author) => setGot((g) => (g && typeof g.answer === "object" && "found" in g.answer ? { ...g, answer: { found: g.answer.found.map((b) => (b.id === id ? { ...b, author } : b)) } } : g)));
  }, [shamela, got?.typed, typed]);
  return { answer: !arabic ? "none" : letters.length < 3 ? "short" : got?.typed === typed ? got.answer : "searching", again: () => setTries((n) => n + 1) };
}

/** The books of one library. The other one is never searched here: it is always clear where a book comes from. */
export default function Library() {
  const { from: which, typed: given } = useLocalSearchParams<{ from: From; typed?: string }>(), from: From = which === "shamela" ? "shamela" : "abu-zaid";
  return <Books key={from} from={from} given={given ?? ""} />;
}

function Books({ from, given }: { from: From; /** Typed in the other library */ given: string }) {
  const store = useStore(), shamela = useShamela(), router = useRouter(), takeNotes = useTakeNotes(), insets = useSafeAreaInsets(), own = from === "abu-zaid", { arabic, english, tones, find } = LIBRARIES[from];
  const mine = useStored((s) => s.shelf(), []);
  const [books, setBooks] = useState<Book[]>();
  const [error, setError] = useState<{ message: string; again: () => void }>();
  const [fetching, setFetching] = useState(own);
  const [getting, setGetting] = useState<Listed>(), [far, setFar] = useState(0);
  const [got, setGot] = useState<Listed & { whole: boolean }>(); // the one added just now
  const [typed, setTyped] = useState(given);
  const { answer, again } = useShamelaBooks(own ? "" : typed);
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
  useEffect(() => { if (own) void load(); }, [own, load]);
  /** This one book is fetched, now that it is wanted, and stays on the phone. One of Shamela comes from there straight to the phone. */
  const add = async (book: Listed) => {
    setGetting(book); setFar(0); setGot(undefined); setError(undefined);
    try {
      let whole = true;
      if (!own) ({ whole } = await shamela.add(book.id, book.name, setFar)); else await store.saveBook(await studyBook(book.id));
      setGot({ ...book, whole });
    } catch (e) {
      setError({ message: (e as Error).message, again: () => void add(book) });
    }
    setGetting(undefined);
  };
  const ours = useMemo(() => {
    const words = fold(typed).split(" ").filter(Boolean);
    return (books ?? []).filter((b) => { const all = fold([b.title.ur, b.title.ar, b.title.roman, b.name, b.author].join(" ")); return words.every((w) => all.includes(w)); }).map(listed);
  }, [books, typed]);
  const shown = own ? ours : typeof answer === "object" && "found" in answer ? answer.found : [], inArabic = /\p{Script=Arabic}/u.test(typed);
  const book = getting ?? got;
  const have = new Set(mine?.map((b) => b.id));
  return (
    <Screen top={false}>
      <LightBar />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <View style={{ overflow: "hidden", borderBottomLeftRadius: 28, borderBottomRightRadius: 28, paddingTop: insets.top + 4, paddingHorizontal: 20, paddingBottom: 20 }}>
        <Surface tones={tones} glow /><Pattern opacity={0.28} size={[390, 200]} tile={56} />
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          <IconButton icon="back" label="Back to the libraries" tone={color.onAccent} fill="rgba(255,255,255,0.18)" onPress={() => (router.canGoBack() ? router.back() : router.replace("/library"))} />
          <View accessible accessibilityRole="header" accessibilityLabel={english} style={{ flex: 1 }}>
            <Text style={[script("ar", 25), { lineHeight: 46, color: color.onAccent, textAlign: "left" }]}>{arabic}</Text>
            <T as="small" tone={color.onAccent}>{english}</T>
          </View>
          {own && books && fetching && <ActivityIndicator accessibilityLabel="Looking for new books" size="small" color={color.onAccent} />}
        </View>
        <View style={{ marginTop: 16, justifyContent: "center" }}>
          <TextInput style={[inputStyle, { height: 48, paddingRight: 52, backgroundColor: color.card }, inArabic && { fontFamily: font.arabic, fontSize: 18, textAlign: "right" }]} placeholder={find} placeholderTextColor={color.soft} value={typed} onChangeText={setTyped} accessibilityLabel={find} autoCorrect={false} />
          {!!typed && <IconButton icon="close" label="Clear" fill="transparent" tone={color.soft} style={{ position: "absolute", right: 2 }} onPress={() => setTyped("")} />}
        </View>
      </View>
      {!!error && <View style={{ ...rowStyle, borderBottomWidth: 0, paddingHorizontal: 20, backgroundColor: color.sunk, minHeight: 56 }}>
        <T as="small" style={{ flex: 1 }}>{error.message}</T><Button look="bare" onPress={error.again}>Try again</Button>
      </View>}
      <FlatList data={shown} keyExtractor={(b) => String(b.id)} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 4, paddingBottom: 32 }}
        ListEmptyComponent={!own ? <Says answer={answer} onAgain={again} /> : !books ? (error ? <View /> : <Loading>Opening the library…</Loading>) : !typed.trim() ? <View /> : (
          <Empty title="Not in this library" text={inArabic ? "It may be in the other one." : "Try fewer letters."}>
            {inArabic && <Button big style={{ marginTop: 16 }} onPress={() => router.replace(`/library/shamela?typed=${encodeURIComponent(typed)}`)}>Look in Shamela</Button>}
          </Empty>
        )}
        renderItem={({ item: b }) => (
          <View style={{ ...rowStyle, minHeight: own ? 92 : 88, paddingVertical: own ? undefined : 10 }}>
            <Spine id={b.id} />
            {!own ? <View style={{ flex: 1 }}>
              <Text style={[script("ar", 20), { lineHeight: 32, color: color.ink }]}>{b.name}</Text>
              {b.author ? <Text style={[script("ar", 16), { lineHeight: AUTHOR, color: color.soft }]}>{b.author}</Text>
                : b.author === undefined && <View style={{ height: AUTHOR, justifyContent: "center", alignItems: "flex-end" }}><View style={{ width: 88, height: 10, borderRadius: 5, backgroundColor: color.line }} /></View>}
            </View> : <View style={{ flex: 1 }}>
              <T as="strong" name numberOfLines={2}>{plainTitle(b.title, b.name)}</T>
              <T as="small" tone={color.soft}>{b.about}</T>
            </View>}
            {have.has(b.id) ? <Button look="bare" icon="check" onPress={() => takeNotes(b.id, { replace: 2 })}>Open</Button>
              : getting?.id === b.id ? <ActivityIndicator accessibilityLabel="Adding" color={color.accent} style={{ width: 64 }} />
                : <Button look="tint" disabled={getting !== undefined} onPress={() => void add(b)}>Add</Button>}
          </View>
        )} />
      {book && <Animated.View key={book.id} entering={SlideInDown.duration(300)} accessibilityLiveRegion="polite" style={[sheet, { padding: 20, paddingBottom: Math.max(insets.bottom, 20) }]}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          {got ? <Star size={40} fill={color.accent}><Icon name="check" size={18} tone={color.onAccent} /></Star> : <StarSpinner size={40} />}
          <View style={{ flex: 1 }}><T as="strong" name numberOfLines={2}>{plainTitle(book.title, book.name)}</T>
            <T as="small" tone={color.soft}>{!got ? (far ? `Getting this book, ${Math.floor(far * 100)}%…` : "Getting this book…") : got.whole ? "On your phone, ready without internet" : "A long book: each chapter comes when you open it"}</T></View>
          {got && <IconButton icon="close" label="Not now" fill="transparent" tone={color.soft} style={{ marginRight: -12 }} onPress={() => setGot(undefined)} />}
        </View>
        {got && <Animated.View entering={FadeIn.duration(250)}>
          <T as="title" style={{ paddingTop: 20, paddingBottom: 16 }} accessibilityRole="header">I am studying this book under</T>
          <AskProfessor focus onChoose={(p) => store.start(got.id, p).then((n) => replace(router, 2, `/read/${got.id}?notebook=${n}`))} />
        </Animated.View>}
      </Animated.View>}
      </KeyboardAvoidingView>
    </Screen>
  );
}

/** What stands here while there are no books of Shamela to show. */
function Says({ answer, onAgain }: { answer: Answer; onAgain: () => void }) {
  if (answer === "searching") return <Loading>Looking in Shamela…</Loading>;
  if (answer === "short") return <Empty title="Go on typing" text="Three letters or more." />;
  if (answer === "none") return <Empty title="Type the name in Arabic" text="Shamela knows its books by their Arabic names only." above={<Text accessibilityElementsHidden importantForAccessibility="no" style={[script("ar", 44), { color: color.accent, textAlign: "center" }]}>ا ب ت</Text>} />;
  if ("error" in answer) return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginTop: 16, paddingVertical: 12, paddingLeft: 20, paddingRight: 12, borderRadius: 28, backgroundColor: color.sunk }}>
      <T as="small" style={{ flex: 1 }}>{answer.error}</T><Button look="bare" tone={color.accent} onPress={onAgain}>Try again</Button>
    </View>
  );
  return <Empty title="No book has that name" text="Try fewer words." />;
}
function Empty({ title, text, above, children }: { title: string; text: string; above?: ReactNode; /** Under the words */ children?: ReactNode }) {
  return (
    <View accessibilityLiveRegion="polite" style={{ alignItems: "center", gap: 8, paddingTop: 56, paddingHorizontal: 12 }}>
      {above}<T as="title" style={{ textAlign: "center" }}>{title}</T><T tone={color.soft} style={{ textAlign: "center" }}>{text}</T>{children}
    </View>
  );
}
