import type { StudyBook } from "@almaktab/contracts";
import { FlashList, type FlashListRef } from "@shopify/flash-list";
import * as Haptics from "expo-haptics";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { ScrollView, Text, TextInput, useWindowDimensions, View } from "react-native";
import Animated, { FadeInDown, SlideInDown, useSharedValue, withTiming, ZoomIn } from "react-native-reanimated";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Draft, Last } from "../../src/data/store.ts";
import { useStore, useStored } from "../../src/data/use.tsx";
import { byTarget, historyOf, isUntitled, marksOf, notesAt, quoteOf, rowsOf, subtitleOf, targetOf, type Note, type Range, type Row } from "../../src/study/model.ts";
import { count, headingOf, nounOf, plainTitle, verseName } from "../../src/study/names.ts";
import { Contents } from "../../src/ui/contents.tsx";
import { CoverOpens } from "../../src/ui/cover-opens.tsx";
import { NoteRow, Undo } from "../../src/ui/note-row.tsx";
import { Button, Fade, IconButton, Rule, sheet, Star, T } from "../../src/ui/parts.tsx";
import { ReaderTop, type Open } from "../../src/ui/reader-top.tsx";
import { LightBar, Screen } from "../../src/ui/screen.tsx";
import { Segment } from "../../src/ui/segment.tsx";
import { color as day, nightPage, PAGE, Palette, script, type, useColor, type Page } from "../../src/ui/theme.ts";
import { UnitText, Words, type Line, type Look } from "../../src/ui/unit-text.tsx";

const NONE: Note[] = [];

/**
 * One text, two ways of reading it. Studying shows every note ever taken on it; taking notes shows only
 * those of the notebook that is open, so that nothing from another time gets in the way.
 */
export default function Reader() {
  const params = useLocalSearchParams<{ id: string; notebook?: string; at?: string; note?: string; ask?: string; cover?: string }>();
  const id = Number(params.id), store = useStore();
  const book = useStored((s) => s.book(id), [id]);
  const start = useStored((s) => s.recall<string>(`place:${id}`), [id]);
  const page = useStored(async (s) => ({ ...PAGE, ...(await s.recall<Partial<Page>>("translations")), ...(await s.recall<Partial<Page>>("page")) }), []);
  const noted = useStored(async (s) => new Set((await s.notesForBook(id)).map((n) => n.target)), [id]);
  const ready = book && start !== undefined && page && noted;
  return (
    <Palette value={page?.night ? nightPage : day}>
      {page?.night && <LightBar />}
      {ready ? <Pages key={id} book={book} notebook={params.notebook ?? null} start={params.at ?? start} note={params.note ?? null} ask={!!params.ask} noted={noted} page={page} onPage={(p) => { void store.remember("page", p).then(() => store.changed()); }} /> : <Screen>{null}</Screen>}
      {!!params.cover && <CoverOpens id={id} />}
    </Palette>
  );
}

/** What is chosen: a row of the book, and some of its words or all of it. */
interface Chosen { row: number; words: Range | null }

interface PagesProps {
  book: StudyBook; /** To write in from the beginning */ notebook: string | null; /** Key of a row or a text */ start: string | null;
  /** One to show from the beginning, or "all" on the text at the start */ note: string | null; /** Ask whose lesson it is */ ask: boolean;
  noted: Set<string>; page: Page; onPage: (page: Page) => void;
}
function Pages({ book, notebook: given, start, note: wantedNote, ask, noted, page, onPage }: PagesProps) {
  const color = useColor(), store = useStore(), insets = useSafeAreaInsets(), { height } = useWindowDimensions();
  const notebooks = useStored((s) => s.notebooks(book.id), [book.id]);
  const [writing, setWriting] = useState(!!given), [opened, setOpened] = useState(given);
  const notebookId = opened ?? notebooks?.[0]?.id ?? null; // going over to writing carries on with the latest professor
  const notebook = notebooks?.find((n) => n.id === notebookId);
  const notes = useStored((s) => (writing ? (notebookId ? s.notesIn(notebookId) : Promise.resolve([])) : s.notesForBook(book.id)), [writing, notebookId, book.id]) ?? NONE;
  const names = useStored(async (s) => new Map((await s.shelf()).map((b) => [b.id, plainTitle(b.title, b.name)])), []);

  // a title printed twice is shown once, unless there are notes on the second; the first pages have none to show
  const [rows] = useState(() => rowsOf(book).filter((r) => { if (!r.unit && isUntitled(r.section)) return noted.has(r.section.key) || r.section.lostPages.length > 0; const sub = r.unit && subtitleOf(r.section); return !sub || sub.key !== r.unit!.key || noted.has(sub.key); }));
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
  const [begin] = useState(() => (first && !rows[first - 1]!.unit ? first - 1 : first)); // with its title, if that stands right above
  const place = useRef(begin), settling = useRef<number | null>(begin || null);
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
  const [saved, setSaved] = useState<{ id: string; quote: string; lang: string } | null>(null);
  const [deleted, setDeleted] = useState<string | null>(null);
  const [contents, setContents] = useState(false), [top, setTop] = useState<Open>(ask ? "who" : null);
  useEffect(() => { if (!saved && !deleted) return; const t = setTimeout(() => { setSaved(null); setDeleted(null); }, 7000); return () => clearTimeout(t); }, [saved, deleted]);
  const read = useSharedValue(0); // how far down the book, 0 to 1
  const state = useRef({ writing, chosen, viewing, editing, on, rows });
  state.current = { writing, chosen, viewing, editing, on, rows };

  /** The books page goes on from here. */
  const [section, setSection] = useState(rows[first]?.section);
  useEffect(() => {
    const last: Last = { bookId: book.id, notebookId: writing ? notebookId : null, far: section ? (book.sections.findIndex((s) => s.key === section.key) + 1) / book.sections.length : 0 };
    void store.remember("last", last);
  }, [store, book, writing, notebookId, section]);
  useEffect(() => () => store.changed(), [store]);

  /** The place to come back to: the first row on the screen, and how far down the last one is. */
  const reached = (top: number, bottom: number) => {
    const at = rows[top]!;
    place.current = top;
    setSection(at.section);
    read.set(withTiming((bottom + 1) / rows.length));
    void store.remember(`place:${book.id}`, at.key);
  };

  // --- what is being written outlives the screen ---
  const draftKey = notebookId && `draft:${notebookId}`;
  const restored = useRef<string | null>(null); // the draft that is on the screen
  useEffect(() => {
    if (!writing || !draftKey || restored.current === draftKey) return;
    let live = true;
    void store.recall<Draft>(draftKey).then((d) => {
      if (!live) return;
      restored.current = draftKey;
      const row = d ? rows.findIndex((r) => r.key === d.row && targetOf(r) === d.target) : -1;
      if (!d || row < 0) return;
      if (state.current.chosen && !d.editing) { setBody((typed) => typed || d.body); return; } // a word chosen meanwhile stays, with what was typed
      setChosen({ row, words: d.from === null || d.to === null ? null : { from: d.from, to: d.to } });
      setBody(d.body);
      setEditing(d.editing);
      void go(row, 150);
    });
    return () => { live = false; };
  }, [writing, draftKey, rows, store, go]);
  const keep = useCallback(async () => {
    if (!writing || !draftKey || restored.current !== draftKey) return;
    const row = chosen && rows[chosen.row];
    const draft: Draft | null = row && body.trim() ? { target: targetOf(row), row: row.key, from: chosen.words?.from ?? null, to: chosen.words?.to ?? null, editing, body } : null;
    await store.remember(draftKey, draft);
  }, [writing, draftKey, chosen, body, editing, rows, store]);
  useEffect(() => { const timer = setTimeout(() => void keep(), 300); return () => clearTimeout(timer); }, [keep]);

  /** A new place to write about. What is typed stays, unless it was a saved note opened for editing. */
  const choose = useCallback((next: Chosen, focus = true) => {
    if (state.current.editing) setBody("");
    setEditing(null); setViewing(null); setSaved(null); setTop(null); setChosen(next);
    if (focus) write();
  }, []);
  const close = useCallback(() => {
    wanted.current = false;
    if (state.current.editing) setBody("");
    setChosen(null); setViewing(null); setEditing(null); setSaved(null);
  }, []);

  const tap = useCallback((index: number, word: number) => {
    const s = state.current, row = s.rows[index]!, here = s.on.get(targetOf(row)) ?? NONE;
    setTop(null);
    if (!s.writing) {
      setDeleted(null);
      setChosen({ row: index, words: { from: word, to: word } });
      return;
    }
    const own = notesAt(here, row.words, word), same = s.chosen?.row === index && s.chosen.words?.from === word && s.chosen.words.to === word;
    if (own.length && !(same && s.viewing)) {
      if (s.editing) setBody("");
      setEditing(null); setSaved(null);
      setChosen({ row: index, words: { from: word, to: word } });
      setViewing({ ids: own.map((n) => n.id), at: 0 });
    } else choose({ row: index, words: same && !s.viewing ? null : { from: word, to: word } });
  }, [choose]);
  const slide = useCallback((index: number, words: Range, done: boolean) => {
    if (!done) { if (state.current.editing) setBody(""); setEditing(null); setViewing(null); setSaved(null); setChosen({ row: index, words }); }
    else write();
  }, []);
  /** Moves the page up when a footnote that was opened reaches below what can be seen. */
  const reveal = useCallback((y: number, tall: number) => {
    const l = list.current, below = y + Math.min(tall, height * 0.4) - (height - 180);
    if (l && below > 0) l.scrollToOffset({ offset: l.getAbsoluteLastScrollOffset() - l.getFirstItemOffset() + below, animated: true, skipFirstItemOffset: false });
  }, [height]);

  const switchTo = (write: boolean) => {
    if (write === writing) return;
    close(); setDeleted(null); setTop(null);
    if (write && !notebookId) setTop("who"); else setWriting(write); // whose lesson is it?
  };
  /** Writing goes on with this one, on the word that was chosen for it if there is one. */
  const writeIn = async (id: string) => {
    await keep();
    setTop(null); setDeleted(null); setSaved(null); setViewing(null); setEditing(null);
    if (id !== notebookId) setBody("");
    if (writing) setChosen(null); else if (chosen) write();
    setOpened(id); setWriting(true);
  };
  const noteThis = () => { if (notebookId) void writeIn(notebookId); else setTop("who"); };

  const row = chosen ? rows[chosen.row]! : null;
  const open = viewing && notes.find((n) => n.id === viewing.ids[viewing.at]);
  const whole = !!chosen && (!chosen.words || (chosen.words.from === 0 && chosen.words.to === row!.words.length - 1));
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
    const id = await store.addNote({ notebookId, target: targetOf(row), from: words?.from ?? null, to: words?.to ?? null, quote: words ? quoteOf(row.words, words) : "", heading: headingOf(row.title, row.unit), body: text });
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined); // not every phone can
    setChosen(null); setDeleted(null); setSaved({ id, quote: words ? quoteOf(row.words, words) : "", lang: row.lang });
  };

  // the rows with notes, for going from one to the next while studying
  const stops = useMemo(() => {
    const seen = new Set<string>();
    return rows.flatMap((r, i) => { const t = targetOf(r); return on.has(t) && !seen.has(t) ? (seen.add(t), [i]) : []; });
  }, [rows, on]);
  const here = !writing && row ? on.get(targetOf(row)) ?? NONE : NONE;
  const history = here.length > 0 && (!chosen!.words || marksOf(here, row!.words).whole || notesAt(here, row!.words, chosen!.words.from).length > 0) ? here : null;
  const plain = !writing && !!row && !history; // a word nobody has written about yet
  const step = (by: number) => {
    const here = stops.findIndex((i) => targetOf(rows[i]!) === targetOf(row!)), next = stops[(here + by + stops.length) % stops.length]!;
    setDeleted(null); setChosen({ row: next, words: null });
    void go(next, 80);
  };

  // opened for a note: the one a search found, or all on a text
  const wantedDone = useRef(false);
  useEffect(() => {
    if (!wantedNote || wantedDone.current || !notes.length) return;
    wantedDone.current = true;
    const note = notes.find((n) => n.id === wantedNote);
    setChosen({ row: first, words: note ? notesRange(note, rows[first]!) : null });
  }, [wantedNote, notes, rows, first]);

  const about = writing ? notebook?.professor ?? "" : notes.length ? `All notes, ${count(new Set(notes.map((n) => n.professor)).size, "professor")}` : "No notes yet";
  const hint = writing && notebook && !notebook.notes && !saved && !deleted;
  const float = !row;
  const activeSection = writing && chosen ? row!.section.key : null;

  if (contents) return <Contents book={book} rows={rows} on={on} here={section?.key} onClose={() => setContents(false)} onOpen={(i) => { reached(i, i); settling.current = i || null; close(); setContents(false); }} />;
  return (
    <Screen>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ReaderTop title={plainTitle(book.title, book.name)} about={about} read={read} open={top} onOpen={setTop} onContents={() => { setTop(null); setContents(true); }}
          notebooks={notebooks ?? []} current={writing ? notebookId : null} onNotebook={(n) => void writeIn(n)} onProfessor={(p) => void store.start(book.id, p).then(writeIn)} page={page} onPage={onPage} />
        <View style={{ flex: 1 }}>
        <FlashList ref={list} data={rows} keyExtractor={(r) => r.key} getItemType={(r) => (r.unit ? r.unit.lang : "section")}
          initialScrollIndex={place.current} onLoad={() => { if (place.current) void go(place.current, 120); }} /* its own first scroll, by the guess, ends after 100 ms */ keyboardShouldPersistTaps="handled" extraData={{ on, chosen, viewing, writing, page, activeSection, color }}
          onViewableItemsChanged={({ viewableItems }) => { const top = viewableItems[0]?.index; if (top != null && settling.current === null) reached(top, viewableItems.at(-1)?.index ?? top); }}
          contentContainerStyle={{ paddingBottom: 160 }}
          renderItem={({ item, index }) => (
            <RowView row={item} index={index} notes={on.get(targetOf(item)) ?? NONE} writing={writing} dim={!!activeSection && activeSection !== item.section.key}
              above={rows[index - 1]} words={chosen?.row === index ? chosen.words : null} open={chosen?.row === index ? open ?? null : null}
              onTap={tap} onSlide={slide} onReveal={reveal} page={page}
              onSee={(ids) => { setEditing(null); setSaved(null); setChosen({ row: index, words: null }); setViewing({ ids, at: 0 }); }} />
          )} />

          {float && <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, paddingTop: 40, paddingHorizontal: 20, paddingBottom: Math.max(insets.bottom, 16), pointerEvents: "box-none" }}>
            <Fade />
            {saved && <Animated.View entering={FadeInDown.duration(300)} accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 44 }}>
              <Animated.View entering={ZoomIn.springify().damping(12)}><Star size={20} fill={color.accent} /></Animated.View><T as="smallStrong">Saved</T><Quote text={saved.quote} lang={saved.lang} />
              <Button look="bare" onPress={() => { void store.setDeleted(saved.id, true); setSaved(null); }}>Undo</Button>
            </Animated.View>}
            {deleted && <Undo id={deleted} onDone={() => setDeleted(null)} />}
            {hint && <T as="small" style={{ textAlign: "center", paddingBottom: 12 }}>Tap a word of a text or a title, or slide across a few</T>}
            <Segment labels={["Study", "Take notes"]} second={writing} onChange={switchTo} />
          </View>}
        </View>

        {!float && deleted && <Undo id={deleted} onDone={() => setDeleted(null)} />}
        {plain && (
          <Animated.View entering={SlideInDown.duration(240)} style={[panel(insets.bottom, color.card), { flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 16 }]}>
            <View style={{ flex: 1 }}>
              {chosen!.words ? <Quote text={quoteOf(row.words, chosen!.words)} lang={row.lang} /> : <T as="strong">{`This ${nounOf(row.unit)}`}</T>}
              <T as="small" tone={color.soft}>No notes here yet</T>
            </View>
            <Button look="tint" icon="edit" onPress={noteThis}>Take a note</Button>
            <IconButton icon="close" label="Close" fill="transparent" tone={color.soft} style={{ marginRight: -12 }} onPress={() => setChosen(null)} />
          </Animated.View>
        )}

        {writing && row && (
          <Animated.View entering={SlideInDown.duration(260)} style={panel(insets.bottom, color.card)}>
            <View style={{ flexDirection: "row", alignItems: "center", minHeight: 44, gap: 4, marginBottom: 12 }}>
              <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8 }} accessibilityLiveRegion="polite">
                <T as="smallStrong" tone={color.accent}>{open ? placeOf(open, row) : whole ? `Whole ${nounOf(row.unit)}` : chosen!.words!.from === chosen!.words!.to ? "Word" : "Phrase"}</T>
                <Quote text={open ? open.quote : whole ? "" : quoteOf(row.words, chosen!.words!)} lang={row.lang} />
              </View>
              {!open && !whole && !editing && <Button onPress={() => choose({ row: chosen!.row, words: { from: 0, to: row.words.length - 1 } })}>{`Whole ${nounOf(row.unit)}`}</Button>}
              {editing && <Button look="bare" tone={color.accent} onPress={() => { void store.setDeleted(editing, true); setDeleted(editing); setBody(""); setEditing(null); setChosen(null); }}>Delete</Button>}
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
                <TextInput ref={fieldRef} multiline value={body} onChangeText={(t) => { setBody(t); }} textAlignVertical="top" accessibilityLabel="Your note"
                  placeholder="What did you learn?" placeholderTextColor={color.soft}
                  style={[type.body, { flex: 1, minWidth: 0, minHeight: 56, maxHeight: 152, color: color.ink, backgroundColor: color.sunk, borderRadius: 28, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 16 }]} />
                <Button look="main" big disabled={!body.trim()} onPress={() => void save()}>Save</Button>
              </View>
            )}
          </Animated.View>
        )}

        {history && row && (
          <Animated.View entering={SlideInDown.duration(260)} style={[panel(insets.bottom, color.card), { maxHeight: height * 0.5 }]}>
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
                  {g.quote ? <Text style={[script(row.lang, row.lang === "ur" ? 16 : 21), { color: color.accent, textAlign: "left", paddingLeft: 44 }]}>{g.quote}</Text> : <T as="smallStrong" tone={color.accent} style={{ paddingLeft: 44 }}>{`On the whole ${nounOf(row.unit)}`}</T>}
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

const panel = (bottom: number, backgroundColor: string) => ({
  ...sheet, backgroundColor, paddingHorizontal: 20, paddingTop: 10, paddingBottom: Math.max(bottom, 16),
}) as const;
const placeOf = (n: Note, row: Row) => (n.from === null ? `Whole ${nounOf(row.unit)}` : n.from === n.to ? "Word" : "Phrase");
const notesRange = (n: Note, row: Row): Range | null => {
  const marks = marksOf([n], row.words).words, from = marks.indexOf(true);
  return from < 0 ? null : { from, to: marks.lastIndexOf(true) };
};
/** Long quotes show how they begin and end: cutting Arabic off mid-line breaks its letters. */
function Quote({ text, lang }: { text: string; lang: string }) {
  const color = useColor(), words = text.split(" ");
  if (!text) return null;
  return <Text style={[script(lang, lang === "ur" ? 14 : 19), { color: color.accent, flexShrink: 1, textAlign: "left" }]}>{words.length < 5 ? text : `${words.slice(0, 2).join(" ")} … ${words.at(-1)}`}</Text>;
}

interface RowProps {
  row: Row; index: number; notes: Note[]; writing: boolean; dim: boolean; /** The row before it */ above: Row | undefined; words: Range | null; open: Note | null; page: Page;
  onTap: (row: number, word: number) => void; onSlide: (row: number, words: Range, done: boolean) => void; onReveal: (y: number, height: number) => void; onSee: (ids: string[]) => void;
}
function RowView({ row, index, notes, writing, dim, above, words, open, page, onTap, onSlide, onReveal, onSee }: RowProps) {
  const color = useColor();
  const marks = useMemo(() => marksOf(notes, row.words), [notes, row]);
  const whole = notes.filter((n) => n.from === null);
  const tapped = !writing && words ? notesAt(notes, row.words, words.from)[0] : null;
  const lit = open ? notesRange(open, row) : writing ? words : tapped ? notesRange(tapped, row) : words;
  const look = useMemo<Look>(() => ({ noted: marks.words, whole: marks.whole, lit, studying: !writing }), [marks, lit?.from, lit?.to, writing]);
  const tap = useCallback((w: number) => onTap(index, w), [onTap, index]);
  const slide = useCallback((w: Range, done: boolean) => onSlide(index, w, done), [onSlide, index]);
  const scale = page.size / PAGE.size, own = row.title.script, small = row.depth > 0;
  // a section stands in ink; what is inside it is lighter and a little smaller
  const heading = useMemo<Line[]>(() => (row.unit ? [] : [{
    text: own?.text ?? row.title.roman, bold: true, tone: small ? color.soft : color.ink,
    size: Math.round((row.lang === "ur" ? (small ? 18 : 21) : row.lang === "ar" ? (small ? 23 : 27) : small ? 17 : 20) * scale),
  }]), [row, own, small, color, scale]);
  const seen = whole.length > 0 && <Button look="bare" tone={color.accent} style={{ alignSelf: row.lang === "en" ? "flex-start" : "flex-end", paddingHorizontal: 0 }} onPress={() => onSee(whole.map((n) => n.id))}>{`${count(whole.length, "note")} on the whole ${nounOf(row.unit)}`}</Button>;
  if (row.unit) return (
    <View style={{ paddingHorizontal: 20, paddingTop: !row.cover ? 16 : above ? 0 : 48, opacity: dim ? 0.45 : 1 }}>
      {above?.cover && !row.cover && <View style={{ paddingTop: 32, paddingBottom: 24 }}><Rule star /></View>}
      <UnitText unit={row.unit} look={look} onTap={tap} {...(writing && { onSlide: slide })} shown={page} scale={scale} onReveal={onReveal} {...(row.cover && { cover: above?.cover ? "under" : "title" })} />
      {writing && seen}
    </View>
  );
  const under = own ? row.title.roman || subtitleOf(row.section)?.text : "", lost = row.section.lostPages;
  // no line between a section and the first one inside it: they belong together
  const line = above && !(small && !above.unit);
  return (
    <View style={{ paddingHorizontal: 20, paddingTop: line ? 40 : small ? 8 : 24, opacity: dim ? 0.45 : 1 }}>
      {line && <View style={{ paddingBottom: small ? 20 : 28 }}><Rule star={!small} /></View>}
      <Words lines={heading} lang={row.lang} look={look} onTap={tap} {...(writing && { onSlide: slide })} header />
      {!!under && <T as="small" tone={color.soft} style={{ textAlign: "right" }}>{under}</T>}
      {writing && seen}
      {lost.length > 0 && <T as="small" tone={color.soft} style={{ paddingTop: 12 }}>{`${lost.length === 1 ? `Page ${lost[0]}` : `Pages ${lost[0]}–${lost.at(-1)}`} could not be read as text. The printed book has ${lost.length === 1 ? "it" : "them"}.`}</T>}
    </View>
  );
}
