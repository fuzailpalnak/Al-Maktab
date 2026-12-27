import type { StudyBook } from "@almaktab/contracts";
import { FlashList, type FlashListRef } from "@shopify/flash-list";
import * as Haptics from "expo-haptics";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { FlatList, Pressable, ScrollView, Text, TextInput, useWindowDimensions, View } from "react-native";
import Animated, { FadeIn, SlideInDown, useAnimatedStyle, useSharedValue, withTiming, ZoomIn } from "react-native-reanimated";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Draft, Last } from "../../src/data/store.ts";
import { useStore, useStored } from "../../src/data/use.tsx";
import { byTarget, historyOf, marksOf, notesAt, quoteOf, rowsOf, targetOf, type Note, type Range, type Row } from "../../src/study/model.ts";
import { count, headingOf, month, nounOf, plainTitle, tally, titleOf, verseName } from "../../src/study/names.ts";
import { NoteRow, Undo } from "../../src/ui/note-row.tsx";
import { Button, Header, IconButton, rowStyle, sheet, Star, T } from "../../src/ui/parts.tsx";
import { Screen } from "../../src/ui/screen.tsx";
import { color, script, type } from "../../src/ui/theme.ts";
import { UnitText, type Look } from "../../src/ui/unit-text.tsx";

const NONE: Note[] = [];
type Shown = { ur: boolean; en: boolean };

/**
 * One text, two ways of reading it. Studying shows every note ever taken on it; taking notes shows only
 * those of the notebook that is open, so that nothing from another time gets in the way.
 */
export default function Reader() {
  const { id: bookParam, notebook, at } = useLocalSearchParams<{ id: string; notebook?: string; at?: string }>();
  const id = Number(bookParam), store = useStore();
  const book = useStored((s) => s.book(id), [id]);
  const start = useStored((s) => s.recall<string>(`place:${id}`), [id]);
  const shown = useStored((s) => s.recall<Shown>("translations"), []);
  if (!book || start === undefined || shown === undefined) return <Screen>{null}</Screen>;
  return <Pages key={id} book={book} notebook={notebook ?? null} start={at ?? start} shown={shown ?? { ur: false, en: false }} onShow={(s) => { void store.remember("translations", s).then(() => store.changed()); }} />;
}

/** What is chosen: a row of the book, and some of its words or all of it. */
interface Chosen { row: number; words: Range | null }

function Pages({ book, notebook: opened, start, shown, onShow }: { book: StudyBook; notebook: string | null; start: string | null; shown: Shown; onShow: (s: Shown) => void }) {
  const store = useStore(), router = useRouter(), insets = useSafeAreaInsets(), { height } = useWindowDimensions();
  const notebooks = useStored((s) => s.notebooks(book.id), [book.id]);
  const [writing, setWriting] = useState(!!opened);
  const notebookId = opened ?? notebooks?.[0]?.id ?? null; // going over to writing carries on with the latest professor
  const notebook = notebooks?.find((n) => n.id === notebookId);
  const notes = useStored((s) => (writing ? (notebookId ? s.notesIn(notebookId) : Promise.resolve([])) : s.notesForBook(book.id)), [writing, notebookId, book.id]) ?? NONE;
  const names = useStored(async (s) => new Map((await s.shelf()).map((b) => [b.id, plainTitle(b.title, b.name)])), []);

  const rows = useMemo(() => rowsOf(book), [book]);
  const on = useMemo(() => byTarget(notes), [notes]);
  const list = useRef<FlashListRef<Row>>(null), field = useRef<ComponentRef<typeof TextInput>>(null), wanted = useRef(false);
  /** Opens the keyboard, now or as soon as the field is there: on a slow phone the writing bar comes later than this. */
  const write = useCallback(() => {
    wanted.current = true;
    setTimeout(() => { if (wanted.current && field.current) { wanted.current = false; field.current.focus(); } }, 60);
  }, []);
  const fieldRef = useCallback((f: ComponentRef<typeof TextInput> | null) => { field.current = f; if (f && wanted.current) write(); }, [write]);
  // where the list opens, now and when it comes back from the contents
  const [first] = useState(() => {
    // a place is the row's own key, or (from a search) the key of the text
    const i = rows.findIndex((r) => r.key === start);
    return Math.max(0, i >= 0 ? i : rows.findIndex((r) => targetOf(r) === start));
  });
  const place = useRef(first), settling = useRef<number | null>(first || null);
  /**
   * Goes to a row. The list guesses how high unseen rows are, and only the rows on screen have a place that
   * can be trusted: so reckon from those, by the heights known so far, and again until the row is on top.
   */
  const go = useCallback(async (index: number, wait = 0) => {
    settling.current = index;
    for (let i = 0; i < 20 && settling.current === index; i++) {
      await new Promise((r) => setTimeout(r, i ? 40 : wait));
      const l = list.current;
      if (!l) break;
      const { startIndex: first, endIndex: last } = l.computeVisibleIndices();
      const seen = Math.min(Math.max(index, first), last), from = l.getLayout(seen);
      if (!from) break;
      let top = from.y;
      for (let k = index; k < seen; k++) top -= l.getLayout(k)?.height ?? 0;
      for (let k = seen; k < index; k++) top += l.getLayout(k)?.height ?? 0;
      if (seen === index && Math.abs(l.getAbsoluteLastScrollOffset() - l.getFirstItemOffset() - top) < 2) break;
      l.scrollToOffset({ offset: top, animated: false, skipFirstItemOffset: false });
    }
    if (settling.current === index) settling.current = null;
  }, []);

  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [viewing, setViewing] = useState<{ ids: string[]; at: number } | null>(null); // a note of this notebook, open to read
  const [editing, setEditing] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [saved, setSaved] = useState(false);
  const [deleted, setDeleted] = useState<string | null>(null);
  const [contents, setContents] = useState(false), [languages, setLanguages] = useState(false);
  const read = useSharedValue(0); // how far down the book, 0 to 1
  const state = useRef({ writing, chosen, viewing, editing, on, rows });
  state.current = { writing, chosen, viewing, editing, on, rows };

  /** The books page goes on from here. */
  const [section, setSection] = useState(rows[first]?.section);
  useEffect(() => {
    const last: Last = { bookId: book.id, notebookId: writing ? notebookId : null, no: section ? titleOf(section.title).no : "" };
    void store.remember("last", last);
  }, [store, book.id, writing, notebookId, section]);
  useEffect(() => () => store.changed(), [store]);

  // --- what is being written outlives the screen ---
  const draftKey = notebookId && `draft:${notebookId}`;
  const restored = useRef(false);
  useEffect(() => {
    if (!writing || !draftKey || restored.current) return;
    restored.current = true;
    void store.recall<Draft>(draftKey).then((d) => {
      const row = d ? rows.findIndex((r) => r.key === d.row && targetOf(r) === d.target) : -1;
      if (!d || row < 0) return;
      setChosen({ row, words: d.from === null || d.to === null ? null : { from: d.from, to: d.to } });
      setBody(d.body);
      setEditing(d.editing);
      void go(row, 150);
    });
  }, [writing, draftKey, rows, store, go]);
  useEffect(() => {
    if (!writing || !draftKey || !restored.current) return;
    const timer = setTimeout(() => {
      const row = chosen && rows[chosen.row];
      const draft: Draft | null = row && body.trim() ? { target: targetOf(row), row: row.key, from: chosen.words?.from ?? null, to: chosen.words?.to ?? null, editing, body } : null;
      void store.remember(draftKey, draft);
    }, 300);
    return () => clearTimeout(timer);
  }, [writing, draftKey, chosen, body, editing, rows, store]);

  /** A new place to write about. What is typed stays, unless it was a saved note opened for editing. */
  const choose = useCallback((next: Chosen, focus = true) => {
    if (state.current.editing) setBody("");
    setEditing(null); setViewing(null); setSaved(false); setChosen(next);
    if (focus) write();
  }, []);
  const close = useCallback(() => {
    wanted.current = false;
    if (state.current.editing) setBody("");
    setChosen(null); setViewing(null); setEditing(null); setSaved(false);
  }, []);

  const tap = useCallback((index: number, word: number) => {
    const s = state.current, row = s.rows[index]!, here = s.on.get(targetOf(row)) ?? NONE;
    if (!s.writing) {
      if (!here.length || !(marksOf(here, row.words).whole || notesAt(here, row.words, word).length)) { setChosen(null); return; }
      setDeleted(null);
      setChosen({ row: index, words: { from: word, to: word } });
      return;
    }
    const own = notesAt(here, row.words, word), same = s.chosen?.row === index && s.chosen.words?.from === word && s.chosen.words.to === word;
    if (own.length && !(same && s.viewing)) {
      if (s.editing) setBody("");
      setEditing(null); setSaved(false);
      setChosen({ row: index, words: { from: word, to: word } });
      setViewing({ ids: own.map((n) => n.id), at: 0 });
    } else choose({ row: index, words: same && !s.viewing ? null : { from: word, to: word } });
  }, [choose]);
  const slide = useCallback((index: number, words: Range, done: boolean) => {
    if (!done) { if (state.current.editing) setBody(""); setEditing(null); setViewing(null); setSaved(false); setChosen({ row: index, words }); }
    else write();
  }, []);
  const title = useCallback((index: number) => {
    const s = state.current;
    if (s.writing) choose({ row: index, words: null });
    else if (s.on.has(targetOf(s.rows[index]!))) { setDeleted(null); setChosen({ row: index, words: null }); }
  }, [choose]);

  const switchTo = (write: boolean) => {
    if (write === writing) return;
    if (write && !notebookId) { router.replace(`/book/${book.id}`); return; } // whose lesson is it?
    close(); setDeleted(null); setWriting(write);
  };

  const row = chosen ? rows[chosen.row]! : null;
  const open = viewing && notes.find((n) => n.id === viewing.ids[viewing.at]);
  const whole = !!chosen && (!chosen.words || (!!row?.unit && chosen.words.from === 0 && chosen.words.to === row.words.length - 1));
  const save = async () => {
    const text = body.trim();
    if (!text || !row || !notebookId) return;
    setBody("");
    if (editing) {
      await store.editNote(editing, text);
      setViewing({ ids: [editing], at: 0 }); setEditing(null);
      return;
    }
    const words = whole ? null : chosen!.words;
    await store.addNote({ notebookId, target: targetOf(row), from: words?.from ?? null, to: words?.to ?? null, quote: words ? quoteOf(row.words, words) : "", heading: headingOf(row.section, row.unit), body: text });
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined); // not every phone can
    setChosen(null); setSaved(true);
  };

  // the rows with notes, for going from one to the next while studying
  const stops = useMemo(() => {
    const seen = new Set<string>();
    return rows.flatMap((r, i) => { const t = targetOf(r); return on.has(t) && !seen.has(t) ? (seen.add(t), [i]) : []; });
  }, [rows, on]);
  const history = !writing && row && on.get(targetOf(row));
  const step = (by: number) => {
    const here = stops.findIndex((i) => targetOf(rows[i]!) === targetOf(row!)), next = stops[(here + by + stops.length) % stops.length]!;
    setDeleted(null); setChosen({ row: next, words: null });
    void go(next, 80);
  };

  const own = notes.filter((n) => n.bookId === book.id), elsewhere = notes.length - own.length;
  const about = writing ? (notebook ? `${notebook.professor}, ${month(notebook.startedAt)}` : "")
    : tally(own.length, new Set(own.map((n) => n.professor)).size, elsewhere) || "No notes yet";
  const hint = saved ? "Saved. Tap the next word when you’re ready." : !writing ? (notes.length ? "Tap a highlight to see its notes" : "") : notebook && !notebook.notes ? "Tap a word, or slide across a few" : "";
  const activeSection = writing && chosen ? row!.section.key : null;

  const far = useAnimatedStyle(() => ({ width: `${2 + 98 * read.get()}%` }));
  if (contents) return <Contents book={book} rows={rows} on={on} onClose={() => setContents(false)} onOpen={(i) => { place.current = i; settling.current = i || null; close(); setContents(false); }} />;
  return (
    <Screen>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <View style={{ borderBottomWidth: 2, borderBottomColor: color.line }}>
          <Header title={plainTitle(book.title, book.name)} sub={about} right={<View style={{ flexDirection: "row", marginRight: -10 }}>
            <IconButton icon="languages" label="Translations" fill="transparent" tone={languages || shown.ur || shown.en ? color.accent : color.soft} onPress={() => setLanguages(!languages)} />
            <IconButton icon="list" label="Contents" fill="transparent" tone={color.soft} onPress={() => setContents(true)} />
          </View>}>
            {languages && <Animated.View entering={FadeIn.duration(200)} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <T as="small" tone={color.soft} style={{ flex: 1 }}>Show under the Arabic</T>
              <Button look={shown.ur ? "dark" : "quiet"} onPress={() => onShow({ ...shown, ur: !shown.ur })}>Urdu</Button>
              <Button look={shown.en ? "dark" : "quiet"} onPress={() => onShow({ ...shown, en: !shown.en })}>Roman</Button>
            </Animated.View>}
          </Header>
          <Animated.View style={[{ position: "absolute", left: 0, bottom: -2, height: 2, backgroundColor: color.accent }, far]} />
        </View>
        <FlashList ref={list} data={rows} keyExtractor={(r) => r.key} getItemType={(r) => (r.unit ? r.unit.lang : "section")}
          initialScrollIndex={place.current} onLoad={() => { if (place.current) void go(place.current, 120); }} /* its own first scroll, by the guess, ends after 100 ms */ keyboardShouldPersistTaps="handled" extraData={{ on, chosen, viewing, writing, shown, activeSection }}
          onViewableItemsChanged={({ viewableItems }) => { const top = viewableItems[0]; if (top?.index == null || settling.current !== null) return; place.current = top.index; setSection((top.item as Row).section); read.set(withTiming(((viewableItems.at(-1)?.index ?? 0) + 1) / rows.length)); void store.remember(`place:${book.id}`, (top.item as Row).key); }}
          contentContainerStyle={{ paddingBottom: 48 }}
          renderItem={({ item, index }) => (
            <RowView row={item} index={index} notes={on.get(targetOf(item)) ?? NONE} writing={writing} dim={!!activeSection && activeSection !== item.section.key}
              active={activeSection === item.section.key && !viewing} words={chosen?.row === index ? chosen.words : null} open={chosen?.row === index ? open ?? null : null}
              onTap={tap} onSlide={slide} onTitle={title} shown={shown}
              onSee={(ids) => { setEditing(null); setSaved(false); setChosen({ row: index, words: null }); setViewing({ ids, at: 0 }); }} />
          )} />

        <Undo id={deleted} onDone={() => setDeleted(null)} />
        {!history && !(writing && row) && (
          <View style={{ backgroundColor: color.card, borderTopWidth: 1, borderTopColor: color.line, paddingHorizontal: 20, paddingTop: 12, paddingBottom: Math.max(insets.bottom, 16), gap: 12 }}>
            {!!hint && <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 }}>
              {saved && <Animated.View entering={ZoomIn.springify().damping(12)}><Star size={18} fill={color.accent} /></Animated.View>}<T as="small">{hint}</T>
            </View>}
            <Mode writing={writing} onSwitch={switchTo} />
          </View>
        )}

        {writing && row && (
          <Animated.View entering={SlideInDown.duration(260)} style={panel(insets.bottom)}>
            <View style={{ flexDirection: "row", alignItems: "center", minHeight: 44, gap: 4 }}>
              <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8 }} accessibilityLiveRegion="polite">
                <T as="smallStrong" tone={color.accent}>{open ? placeOf(open, row) : whole ? `Whole ${nounOf(row.unit)}` : chosen!.words!.from === chosen!.words!.to ? "Word" : "Phrase"}</T>
                <Quote text={open ? open.quote : whole ? "" : quoteOf(row.words, chosen!.words!)} lang={row.unit?.lang ?? "ar"} />
              </View>
              {!open && !whole && !editing && <Button look="bare" onPress={() => choose({ row: chosen!.row, words: { from: 0, to: row.words.length - 1 } })}>{`Whole ${nounOf(row.unit)}`}</Button>}
              {open && viewing.ids.length > 1 && <Button look="bare" onPress={() => setViewing({ ...viewing, at: (viewing.at + 1) % viewing.ids.length })}>{`${viewing.at + 1} of ${viewing.ids.length}`}</Button>}
              <IconButton icon="close" label="Close" fill="transparent" tone={color.soft} style={{ marginRight: -12 }} onPress={close} />
            </View>
            {open ? (
              <View style={{ gap: 14 }}>
                <ScrollView style={{ maxHeight: height * 0.25 }}><T selectable>{open.body}</T></ScrollView>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <Button icon="edit" onPress={() => { setEditing(open.id); setBody(open.body); setViewing(null); setChosen({ row: chosen!.row, words: open.from === null ? null : notesRange(open, row) }); write(); }}>Edit</Button>
                  <Button look="tint" icon="plus" onPress={() => choose(chosen!)}>New note</Button>
                </View>
              </View>
            ) : (
              <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
                <TextInput ref={fieldRef} multiline value={body} onChangeText={(t) => { setBody(t); setSaved(false); }} textAlignVertical="top" accessibilityLabel="Your note"
                  placeholder="What did you learn about this?" placeholderTextColor={color.soft}
                  style={[type.body, { flex: 1, minWidth: 0, minHeight: 72, maxHeight: 150, color: color.ink, backgroundColor: color.sunk, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 12 }]} />
                <Button look="main" disabled={!body.trim()} onPress={() => void save()} style={{ height: 48 }}>Save</Button>
              </View>
            )}
          </Animated.View>
        )}

        {history && row && (
          <Animated.View entering={SlideInDown.duration(260)} style={[panel(insets.bottom), { maxHeight: height * 0.5 }]}>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <View style={{ flex: 1 }}>
                <T as="title" numberOfLines={1}>{row.unit ? verseName(row.unit) ?? `This ${nounOf(row.unit)}` : "This section"}</T>
                <T as="small" tone={color.soft}>{count(history.length, "note")}{stops.length > 1 ? `, ${stops.findIndex((i) => targetOf(rows[i]!) === targetOf(row)) + 1} of ${stops.length} in this book` : ""}</T>
              </View>
              {stops.length > 1 && <>
                <IconButton icon="up" label="Previous text with notes" fill="transparent" tone={color.soft} onPress={() => step(-1)} />
                <IconButton icon="down" label="Next text with notes" fill="transparent" tone={color.soft} onPress={() => step(1)} />
              </>}
              <IconButton icon="close" label="Close notes" fill="transparent" tone={color.soft} style={{ marginRight: -12 }} onPress={() => setChosen(null)} />
            </View>
            <ScrollView keyboardShouldPersistTaps="handled">
              {historyOf(history, row.words, chosen!.words?.from ?? null).map((g) => (
                <View key={g.quote + g.notes[0]!.id} style={{ paddingTop: 8 }}>
                  {g.quote ? <Text style={[script(row.unit?.lang ?? "ar", 21), { color: color.accent }]}>{g.quote}</Text> : <T as="smallStrong" tone={color.accent}>{`On the whole ${nounOf(row.unit)}`}</T>}
                  {g.notes.map((n) => <NoteRow key={n.id} note={n} onDeleted={setDeleted} {...(n.bookId !== book.id && { elsewhere: names?.get(n.bookId) ?? "another book" })} />)}
                </View>
              ))}
            </ScrollView>
          </Animated.View>
        )}
      </KeyboardAvoidingView>
    </Screen>
  );
}

const panel = (bottom: number) => ({
  ...sheet, paddingHorizontal: 20, paddingTop: 10, paddingBottom: Math.max(bottom, 16),
}) as const;
const placeOf = (n: Note, row: Row) => (n.from === null ? `Whole ${nounOf(row.unit)}` : n.from === n.to ? "Word" : "Phrase");
const notesRange = (n: Note, row: Row): Range | null => {
  const marks = marksOf([n], row.words).words, from = marks.indexOf(true);
  return from < 0 ? null : { from, to: marks.lastIndexOf(true) };
};
/** Study or take notes, within reach of the thumb. */
function Mode({ writing, onSwitch }: { writing: boolean; onSwitch: (write: boolean) => void }) {
  const [width, setWidth] = useState(0), at = useSharedValue(writing ? 1 : 0);
  useEffect(() => { at.set(withTiming(writing ? 1 : 0, { duration: 260 })); }, [at, writing]);
  const thumb = useAnimatedStyle(() => ({ width: width / 2, transform: [{ translateX: (width / 2) * at.get() }] }), [width]);
  return (
    <View style={{ padding: 4, borderRadius: 28, backgroundColor: color.button }}>
      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ flexDirection: "row" }}>
        <Animated.View style={[{ position: "absolute", top: 0, bottom: 0, left: 0, borderRadius: 24, backgroundColor: color.card, boxShadow: "0 2px 8px rgba(60,30,20,0.12)" }, thumb]} />
        {([["Study", false], ["Take notes", true]] as const).map(([label, write]) => (
          <Pressable key={label} accessibilityRole="button" accessibilityState={{ selected: writing === write }} onPress={() => onSwitch(write)} style={{ flex: 1, height: 48, alignItems: "center", justifyContent: "center" }}>
            <T as="strong" tone={writing === write ? color.ink : color.soft}>{label}</T>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
/** Long quotes show how they begin and end: cutting Arabic off mid-line breaks its letters. */
function Quote({ text, lang }: { text: string; lang: string }) {
  const words = text.split(" ");
  if (!text) return null;
  return <Text style={[script(lang, lang === "ur" ? 14 : 19), { color: color.accent, flexShrink: 1 }]}>{words.length < 5 ? text : `${words.slice(0, 2).join(" ")} … ${words.at(-1)}`}</Text>;
}

interface RowProps {
  row: Row; index: number; notes: Note[]; writing: boolean; dim: boolean; active: boolean; words: Range | null; open: Note | null; shown: Shown;
  onTap: (row: number, word: number) => void; onSlide: (row: number, words: Range, done: boolean) => void; onTitle: (row: number) => void; onSee: (ids: string[]) => void;
}
function RowView({ row, index, notes, writing, dim, active, words, open, shown, onTap, onSlide, onTitle, onSee }: RowProps) {
  const marks = useMemo(() => marksOf(notes, row.words), [notes, row]);
  const whole = notes.filter((n) => n.from === null);
  const tapped = !writing && words ? notesAt(notes, row.words, words.from)[0] : null;
  const lit = open ? notesRange(open, row) : writing ? words : tapped ? notesRange(tapped, row) : null;
  const look = useMemo<Look>(() => ({ noted: marks.words, whole: marks.whole, lit, studying: !writing }), [marks, lit?.from, lit?.to, writing]);
  const tap = useCallback((w: number) => onTap(index, w), [onTap, index]);
  const slide = useCallback((w: Range, done: boolean) => onSlide(index, w, done), [onSlide, index]);
  if (row.unit) return (
    <View style={{ paddingHorizontal: 20, paddingTop: 16, opacity: dim ? 0.45 : 1 }}>
      <UnitText unit={row.unit} look={look} onTap={tap} {...(writing && { onSlide: slide })} shown={shown} />
      {writing && whole.length > 0 && <Button look="bare" style={{ alignSelf: "flex-start", paddingHorizontal: 0 }} onPress={() => onSee(whole.map((n) => n.id))}>{`${count(whole.length, "note")} on the whole ${nounOf(row.unit)}`}</Button>}
    </View>
  );
  const { no, script: own, roman } = titleOf(row.section.title);
  const lost = row.section.lostPages;
  return (
    <View style={{ paddingHorizontal: 20, paddingTop: 32, opacity: dim ? 0.45 : 1 }}>
      <Pressable accessibilityRole="header" onPress={() => onTitle(index)} style={{ flexDirection: "row-reverse", gap: 14, alignItems: "flex-start" }}>
        {!!no && <Star size={46}>{no}</Star>}
        <View style={{ flex: 1, borderRadius: 8, paddingHorizontal: 8, marginHorizontal: -8, backgroundColor: !writing && whole.length ? color.markedWhole : "transparent" }}>
          {own ? <Text style={[script(own.lang, own.lang === "ur" ? 20 : 24, true), { color: color.ink }]}>{own.text}</Text> : !roman && <T as="title">Opening</T>}
          {!!roman && <T tone={own ? color.soft : color.ink} style={{ paddingTop: 4 }}>{roman}</T>}
        </View>
      </Pressable>
      {writing && <View style={{ flexDirection: "row", gap: 4, paddingTop: 12 }}>
        <Button look={active ? "main" : "tint"} icon="plus" onPress={() => onTitle(index)}>{active ? "Writing" : "Add note"}</Button>
        {whole.length > 0 && <Button look="bare" onPress={() => onSee(whole.map((n) => n.id))}>{count(whole.length, "note")}</Button>}
      </View>}
      {lost.length > 0 && <T as="small" tone={color.soft} style={{ paddingTop: 12 }}>{`${lost.length === 1 ? `Page ${lost[0]}` : `Pages ${lost[0]}–${lost.at(-1)}`} could not be read as text. The printed book has ${lost.length === 1 ? "it" : "them"}.`}</T>}
    </View>
  );
}

/** The sections, those with notes marked. */
function Contents({ book, rows, on, onOpen, onClose }: { book: StudyBook; rows: Row[]; on: Map<string, Note[]>; onOpen: (row: number) => void; onClose: () => void }) {
  const sections = useMemo(() => {
    const made = new Map(book.sections.map((s) => [s.key, { section: s, index: -1, notes: 0 }]));
    rows.forEach((r, i) => { const m = made.get(r.section.key)!; if (!r.unit) m.index = i; m.notes += on.get(targetOf(r))?.length ?? 0; });
    return [...made.values()];
  }, [book, rows, on]);
  return (
    <Screen>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 8 }}>
        <T as="hero" style={{ flex: 1 }} accessibilityRole="header">Contents</T>
        <IconButton icon="close" label="Close contents" onPress={onClose} />
      </View>
      <FlatList data={sections} initialNumToRender={30} keyExtractor={(s) => s.section.key} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 32 }}
        renderItem={({ item: { section, index, notes } }) => {
          const { no, script: own, roman } = titleOf(section.title);
          return (
            <Pressable accessibilityRole="button" onPress={() => onOpen(index)} style={{ ...rowStyle, gap: 12, minHeight: 56, paddingVertical: 8, paddingLeft: Math.max(0, section.level - 1) * 12 }}>
              <T as="small" tone={color.soft} style={{ width: 24 }}>{no}</T>
              <View style={{ flex: 1 }}>
                {roman ? <T>{roman}</T> : own ? <Text style={[script(own.lang, own.lang === "ur" ? 16 : 20), { color: color.ink }]}>{own.text}</Text> : <T>Opening</T>}
              </View>
              {notes > 0 && <T as="smallStrong" tone={color.accent}>{count(notes, "note")}</T>}
            </Pressable>
          );
        }} />
    </Screen>
  );
}
