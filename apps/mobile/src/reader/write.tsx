import type { StudyBook } from "@almaktab/contracts";
import { FlashList } from "@shopify/flash-list";
import * as Haptics from "expo-haptics";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { ScrollView, Text, TextInput, useWindowDimensions, View } from "react-native";
import Animated, { FadeInDown, SlideInDown, useSharedValue, withTiming, ZoomIn } from "react-native-reanimated";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Draft, Last, NotebookRow } from "../data/store.ts";
import { useStore, useStored } from "../data/use.tsx";
import { byTarget, marksOf, notesAt, quoteOf, targetOf, type Note, type Range, type Row } from "../study/model.ts";
import { count, headingOf, nounOf, plainTitle, under } from "../study/names.ts";
import { Contents } from "../ui/contents.tsx";
import { NoteMeta } from "../ui/note-meta.tsx";
import { Undo } from "../ui/note-row.tsx";
import { Button, Fade, IconButton, sheet, Star, T } from "../ui/parts.tsx";
import { ReaderTop, type Open } from "../ui/reader-top.tsx";
import { Screen } from "../ui/screen.tsx";
import { script, type, useColor, type Page } from "../ui/theme.ts";
import type { Look } from "../ui/unit-text.tsx";
import { useBookList } from "./book-list.ts";
import { RowView } from "./row-view.tsx";

const NONE: Note[] = [];

/** What is chosen: a row of the book, and some of its words or all of it. */
interface Chosen { row: number; words: Range | null }

interface Props {
  book: StudyBook; rows: Row[]; notebooks: NotebookRow[]; /** The one to write in, if not the latest */ notebook: string | null;
  /** Key of a row or a text */ start: string | null; /** Ask whose lesson it is, if nobody was named yet */ ask: boolean; page: Page; onPage: (page: Page) => void;
}
/** The book in a lesson. Only the notes of the notebook that is open are shown, so that nothing from another time gets in the way. */
export function Write({ book, rows, notebooks, notebook: given, start, ask, page, onPage }: Props) {
  const color = useColor(), store = useStore(), insets = useSafeAreaInsets(), { height } = useWindowDimensions();
  const [opened, setOpened] = useState(given);
  const notebookId = opened ?? notebooks[0]?.id ?? null, notebook = notebooks.find((n) => n.id === notebookId);
  const notes = useStored((s) => (notebookId ? s.notesIn(notebookId) : Promise.resolve([])), [notebookId]) ?? NONE;
  const on = useMemo(() => byTarget(notes), [notes]);
  const field = useRef<ComponentRef<typeof TextInput>>(null), wanted = useRef(false);
  /** Opens the keyboard, now or as soon as the field is there: on a slow phone the writing bar comes later than this. */
  const write = useCallback(() => {
    wanted.current = true;
    setTimeout(() => { if (wanted.current && field.current) { wanted.current = false; field.current.focus(); } }, 60);
  }, []);
  const fieldRef = useCallback((f: ComponentRef<typeof TextInput> | null) => { field.current = f; if (f && wanted.current) write(); }, [write]);

  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [viewing, setViewing] = useState<{ ids: string[]; at: number } | null>(null); // a note of this notebook, open to read
  const [editing, setEditing] = useState<string | null>(null);
  const [body, setBody] = useState(""), [saving, setSaving] = useState(false), [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState<{ id: string; quote: string; lang: string } | null>(null);
  const [deleted, setDeleted] = useState<string | null>(null);
  const [contents, setContents] = useState(false), [top, setTop] = useState<Open>(ask && !notebooks.length ? "who" : null);
  useEffect(() => { if (!saved && !deleted) return; const t = setTimeout(() => { setSaved(null); setDeleted(null); }, 7000); return () => clearTimeout(t); }, [saved, deleted]);
  const read = useSharedValue(0); // how far down the book, 0 to 1
  const state = useRef({ notebookId, chosen, viewing, editing, on });
  state.current = { notebookId, chosen, viewing, editing, on };

  /** The place to come back to: the first row on the screen, and how far down the last one is. */
  const [section, setSection] = useState<Row["section"]>();
  const { props, first, go, reveal, comeBackTo } = useBookList(rows, start, (top, bottom) => {
    const at = rows[top]!;
    setSection(at.section);
    read.set(withTiming((bottom + 1) / rows.length));
    void store.remember(`place:${book.id}`, at.key);
  });
  /** The books page goes on from here. */
  const here = section ?? rows[first]?.section;
  useEffect(() => {
    const last: Last = { bookId: book.id, notebookId, far: here ? (book.sections.findIndex((s) => s.key === here.key) + 1) / book.sections.length : 0 };
    void store.remember("last", last);
  }, [store, book, notebookId, here]);
  useEffect(() => () => store.changed(), [store]);

  // --- what is being written outlives the screen ---
  const draftKey = notebookId && `draft:${notebookId}`;
  const restored = useRef<string | null>(null); // the draft that is on the screen
  useEffect(() => {
    if (!draftKey || restored.current === draftKey) return;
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
  }, [draftKey, rows, store, go]);
  const keep = useCallback(async () => {
    if (!draftKey || restored.current !== draftKey) return;
    const row = chosen && rows[chosen.row];
    const draft: Draft | null = row && body.trim() ? { target: targetOf(row), row: row.key, from: chosen.words?.from ?? null, to: chosen.words?.to ?? null, editing, body } : null;
    await store.remember(draftKey, draft);
  }, [draftKey, chosen, body, editing, rows, store]);
  useEffect(() => { const timer = setTimeout(() => void keep(), 300); return () => clearTimeout(timer); }, [keep]);

  /** Without a notebook the words wait until it is said whose lesson it is. */
  const ready = useCallback(() => { if (state.current.notebookId) write(); else setTop("who"); }, [write]);
  /** A new place to write about. What is typed stays, unless it was a saved note opened for editing. */
  const choose = useCallback((next: Chosen) => {
    if (state.current.editing) setBody("");
    setEditing(null); setViewing(null); setSaved(null); setTop(null); setChosen(next);
    ready();
  }, [ready]);
  const close = useCallback(() => {
    wanted.current = false;
    if (state.current.editing) setBody("");
    setChosen(null); setViewing(null); setEditing(null); setSaved(null);
  }, []);
  const tap = useCallback((index: number, word: number) => {
    const s = state.current, row = rows[index]!, there = s.on.get(targetOf(row)) ?? NONE;
    setTop(null);
    const own = notesAt(there, row.words, word), same = s.chosen?.row === index && s.chosen.words?.from === word && s.chosen.words.to === word;
    if (own.length && !(same && s.viewing)) {
      if (s.editing) setBody("");
      setEditing(null); setSaved(null);
      setChosen({ row: index, words: { from: word, to: word } });
      setViewing({ ids: own.map((n) => n.id), at: 0 });
    } else choose({ row: index, words: same && !s.viewing ? null : { from: word, to: word } });
  }, [rows, choose]);
  const slide = useCallback((index: number, words: Range, done: boolean) => {
    if (!done) { if (state.current.editing) setBody(""); setEditing(null); setViewing(null); setSaved(null); setChosen({ row: index, words }); }
    else ready();
  }, [ready]);

  /** Writing goes on with this one; on the words that were chosen, if they waited for it. */
  const writeIn = async (id: string) => {
    await keep();
    setTop(null); setDeleted(null); setSaved(null); setViewing(null); setEditing(null);
    if (id !== notebookId) setBody("");
    if (notebookId) setChosen(null); else if (chosen) write();
    setOpened(id);
  };

  const row = chosen ? rows[chosen.row]! : null, bar = !!row && !!notebookId;
  const open = viewing && notes.find((n) => n.id === viewing.ids[viewing.at]);
  const whole = !!chosen && (!chosen.words || (chosen.words.from === 0 && chosen.words.to === row!.words.length - 1));
  const save = async () => {
    const text = body.trim();
    if (!text || !row || !notebookId || saving) return;
    setSaving(true); setFailed(false);
    try { await put(text, row, notebookId); } catch (e) { console.error(e); setFailed(true); } // what was typed stays
    setSaving(false);
  };
  const put = async (text: string, row: Row, notebookId: string) => {
    if (editing) {
      await store.editNote(editing, text);
      setBody(""); setViewing({ ids: [editing], at: 0 }); setEditing(null);
      return;
    }
    const words = whole ? null : chosen!.words;
    const id = await store.addNote({ notebookId, target: targetOf(row), from: words?.from ?? null, to: words?.to ?? null, quote: words ? quoteOf(row.words, words) : "", heading: headingOf(row.title, row.unit), body: text });
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined); // not every phone can
    setBody(""); setChosen(null); setDeleted(null); setSaved({ id, quote: words ? quoteOf(row.words, words) : "", lang: row.lang });
  };

  const hint = !notebook?.notes && !saved && !deleted;
  const activeSection = bar ? row.section.key : null;

  if (contents) return <Contents book={book} rows={rows} on={on} here={here?.key} onClose={() => setContents(false)} onOpen={(i) => { comeBackTo(i); close(); setContents(false); }} />;
  return (
    <Screen>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ReaderTop title={plainTitle(book.title, book.name)} about={notebook ? under(notebook.professor) : "Under whom do you study?"} read={read} page={page} onPage={onPage}
          open={top} onOpen={(next) => { if (!notebookId) setChosen(null); setTop(next); }} onContents={() => { setTop(null); setContents(true); }}
          lessons={{ notebooks, current: notebookId, onNotebook: (n) => void writeIn(n), onProfessor: (p) => store.start(book.id, p).then(writeIn) }} />
        <View style={{ flex: 1 }}>
          <FlashList {...props} extraData={{ on, chosen, viewing, page, activeSection, color }}
            renderItem={({ item, index }) => (
              <WriteRow row={item} index={index} notes={on.get(targetOf(item)) ?? NONE} dim={!!activeSection && activeSection !== item.section.key}
                above={rows[index - 1]} words={chosen?.row === index ? chosen.words : null} open={chosen?.row === index ? open ?? null : null}
                onTap={tap} onSlide={slide} onReveal={reveal} page={page}
                onSee={(ids) => { setEditing(null); setSaved(null); setChosen({ row: index, words: null }); setViewing({ ids, at: 0 }); }} />
            )} />

          {!bar && (saved || deleted || hint) && <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, paddingTop: 40, paddingHorizontal: 20, paddingBottom: Math.max(insets.bottom, 16), pointerEvents: "box-none" }}>
            <Fade />
            {saved && <Animated.View entering={FadeInDown.duration(300)} accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 44 }}>
              <Animated.View entering={ZoomIn.springify().damping(12)}><Star size={20} fill={color.accent} /></Animated.View><T as="smallStrong">Saved</T><Quote text={saved.quote} lang={saved.lang} />
              <Button look="bare" onPress={() => { void store.setDeleted(saved.id, true); setSaved(null); }}>Undo</Button>
            </Animated.View>}
            {deleted && <Undo id={deleted} onDone={() => setDeleted(null)} />}
            {hint && <T as="small" style={{ textAlign: "center", paddingBottom: 12 }}>Tap a word of a text or a title, or slide across a few</T>}
          </View>}
        </View>

        {bar && deleted && <Undo id={deleted} onDone={() => setDeleted(null)} />}
        {bar && (
          <Animated.View entering={SlideInDown.duration(260)} style={{ ...sheet, backgroundColor: color.card, paddingHorizontal: 20, paddingTop: 10, paddingBottom: Math.max(insets.bottom, 16) }}>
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
            {failed && <T as="small" tone={color.accent} accessibilityLiveRegion="polite" style={{ paddingBottom: 8 }}>Your note couldn't be saved. Try again.</T>}
            {open ? (
              <View style={{ gap: 14 }}>
                <ScrollView style={{ maxHeight: height * 0.25 }}><T selectable>{open.body}</T><NoteMeta note={open} /></ScrollView>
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
                <Button look="main" big disabled={!body.trim()} busy={saving} onPress={() => void save()}>Save</Button>
              </View>
            )}
          </Animated.View>
        )}
      </KeyboardAvoidingView>
    </Screen>
  );
}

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

interface WriteRowProps {
  row: Row; index: number; notes: Note[]; dim: boolean; above: Row | undefined; words: Range | null; open: Note | null; page: Page;
  onTap: (row: number, word: number) => void; onSlide: (row: number, words: Range, done: boolean) => void; onReveal: (y: number, height: number) => void; onSee: (ids: string[]) => void;
}
function WriteRow({ row, index, notes, dim, above, words, open, page, onTap, onSlide, onReveal, onSee }: WriteRowProps) {
  const color = useColor(), marks = useMemo(() => marksOf(notes, row.words), [notes, row]), whole = notes.filter((n) => n.from === null);
  const lit = open ? notesRange(open, row) : words;
  const look = useMemo<Look>(() => ({ noted: marks.words, whole: marks.whole, lit, studying: false }), [marks, lit?.from, lit?.to]);
  const tap = useCallback((w: number) => onTap(index, w), [onTap, index]);
  const slide = useCallback((w: Range, done: boolean) => onSlide(index, w, done), [onSlide, index]);
  return (
    <RowView row={row} above={above} page={page} look={look} onTap={tap} onSlide={slide} onReveal={onReveal} dim={dim}>
      {whole.length > 0 && <Button look="bare" tone={color.accent} style={{ alignSelf: row.lang === "en" ? "flex-start" : "flex-end", paddingHorizontal: 0 }} onPress={() => onSee(whole.map((n) => n.id))}>{`${count(whole.length, "note")} on the whole ${nounOf(row.unit)}`}</Button>}
    </RowView>
  );
}
