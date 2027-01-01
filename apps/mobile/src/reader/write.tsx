import type { StudyBook } from "@almaktab/contracts";
import { FlashList } from "@shopify/flash-list";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { AppState, Pressable, ScrollView, Text, TextInput, useWindowDimensions, View } from "react-native";
import Animated, { FadeInDown, SlideInDown, useSharedValue, withTiming, ZoomIn } from "react-native-reanimated";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Draft, Last } from "../data/store.ts";
import { useStore, useStored } from "../data/use.tsx";
import { verseWithin, type SaidKind } from "../study/said.ts";
import { byTarget, kindsOf, locate, marksOf, notesAt, notesOnly, quoteOf, targetOf, type Note, type Range, type Row, type Teacher } from "../study/model.ts";
import { count, headingOf, isAlone, namesOf, nounOf, plainTitle, under } from "../study/names.ts";
import { ChooseTeacher } from "../ui/choose-teacher.tsx";
import { Contents } from "../ui/contents.tsx";
import { NoteMeta } from "../ui/note-meta.tsx";
import { Undo } from "../ui/note-row.tsx";
import { Button, Fade, Icon, IconButton, sheet, T } from "../ui/parts.tsx";
import { SaidCard, saidBy } from "../ui/said-card.tsx";
import { AddText, begin, SavedText, withChoice, type Adding } from "./add-text.tsx";
import { AlsoNoted } from "./also-noted.tsx";
import { Mentioned } from "./mentioned.tsx";
import type { More } from "./by-part.tsx";
import { PageSheet } from "../ui/page-sheet.tsx";
import { ReaderTop, type Open } from "../ui/reader-top.tsx";
import { Screen } from "../ui/screen.tsx";
import { TeacherStars } from "../ui/teachers.tsx";
import { script, type, useColor, type Page } from "../ui/theme.ts";
import type { Look } from "../ui/unit-text.tsx";
import { useBookList } from "./book-list.ts";
import { RowView } from "./row-view.tsx";

const NONE: Note[] = [];
/** What was written about a mentioned text, and where: kept until it is saved. */
interface AddingDraft { row: string; target: string; from: number | null; to: number | null; adding: Adding }

/** What is chosen: a row of the book, and some of its words or all of it. `tapped` is the noted word that brought its notes up. */
interface Chosen { row: number; words: Range | null; tapped?: number }
/** Whose teachers are being chosen: those of the lesson, of the note being written, or of one that is there. */
type Pick = "lesson" | "new" | { note: string } | null;

interface Props {
  book: StudyBook; rows: Row[]; teachers: Teacher[]; /** Of the one whose lesson it is */ notebook: string | null;
  /** Key of a row or a text */ start: string | null; page: Page; onPage: (page: Page) => void;
  /** Of a book of Shamela */ more?: More | undefined;
}
/** The book in a lesson. The page shows only which words have notes; a tap on one shows what every teacher taught about it, and room for more. */
export function Write({ book, rows, teachers, notebook: given, start, page, onPage, more }: Props) {
  const color = useColor(), store = useStore(), router = useRouter(), insets = useSafeAreaInsets(), { height } = useWindowDimensions();
  const [lesson, setLesson] = useState(given), teacher = teachers.find((t) => !!lesson && t.ids.includes(lesson));
  const nameOf = (ids: string[]) => teachers.filter((t) => ids.some((id) => t.ids.includes(id))).map((t) => t.name);
  const stored = useStored((s) => s.notesIn(book.id), [book.id]), notes = stored ?? NONE;
  const on = useMemo(() => byTarget(notes), [notes]), fromOthers = useStored((s) => s.notesElsewhere(book.id), [book.id]), others = useMemo(() => byTarget(fromOthers ?? NONE), [fromOthers]), names = useStored((s) => s.bookNames(), []), mentions = useStored((s) => s.mentionedIn(book.id), [book.id]);
  const field = useRef<ComponentRef<typeof TextInput>>(null), wanted = useRef(false);
  /** Opens the keyboard, now or as soon as the field is there: on a slow phone the writing bar comes later than this. */
  const write = useCallback(() => {
    wanted.current = true;
    setTimeout(() => { if (wanted.current && field.current) { wanted.current = false; field.current.focus(); } }, 60);
  }, []);
  const fieldRef = useCallback((f: ComponentRef<typeof TextInput> | null) => { field.current = f; if (!f) setTyping(false); /* gone without a blur */ else if (wanted.current) write(); }, [write]);

  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [own, setOwn] = useState<string[] | null>(null); // teachers of the note being written, when they are not simply the lesson's
  const [pick, setPick] = useState<Pick>(given ? null : "lesson"), [typing, setTyping] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [body, setBody] = useState(""), [saving, setSaving] = useState(false), [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState<Adding | null>(null), [open, setOpen] = useState(false); // a mentioned text with its note, and whether its screen is up
  const [notMeant, setNotMeant] = useState<string | null>(null); // a verse in the note that is only to be text
  const [saved, setSaved] = useState<{ id: string; names: string[]; /** What was added, and the words it was added at */ added?: { adding: Adding; quote: string; noun: string } } | null>(null);
  const [deleted, setDeleted] = useState<string | null>(null);
  const [contents, setContents] = useState(false), [top, setTop] = useState<Open>(null);
  useEffect(() => { if (!saved && !deleted) return; const t = setTimeout(() => { setSaved(null); setDeleted(null); }, 7000); return () => clearTimeout(t); }, [saved, deleted]);
  const read = useSharedValue(0); // how far down the book, 0 to 1
  const state = useRef({ lesson, chosen, editing, on, body, teachers, open });
  state.current = { lesson, chosen, editing, on, body, teachers, open };

  /** The place to come back to: the first row on the screen, and how far down the last one is. */
  const [section, setSection] = useState<Row["section"]>();
  const { props, first, go, reveal, comeBackTo } = useBookList(rows, start, (top, bottom) => {
    const at = rows[top]!;
    setSection(at.section);
    read.set(withTiming(more?.far(rows[bottom]!.section) ?? (bottom + 1) / rows.length));
    void store.remember(`place:${book.id}`, at.key);
  });
  /** The books page goes on from here. */
  const here = section ?? rows[first]?.section;
  useEffect(() => {
    const last: Last = { bookId: book.id, far: here ? more?.far(here) ?? (book.sections.findIndex((s) => s.key === here.key) + 1) / book.sections.length : 0 };
    void store.remember("last", last);
  }, [store, book, here, more]);
  // the lesson goes on while the book is open; back after hours, or the next day, it is asked again whose it is
  useEffect(() => { if (lesson) void store.inLesson(book.id, lesson); }, [store, book.id, lesson, here]);
  useEffect(() => {
    const mark = async () => { const { lesson } = state.current; if (lesson) await store.inLesson(book.id, lesson); };
    let away = false;
    const app = AppState.addEventListener("change", (s) => {
      if (s !== "active") { if (!away) { away = true; void mark(); } return; }
      if (!away) return;
      away = false;
      void store.lesson(book.id).then((goesOn) => { if (!goesOn && !state.current.body.trim() && !state.current.open) { setChosen(null); setEditing(null); setPick("lesson"); } else void mark(); });
    });
    return () => { app.remove(); void mark().finally(() => store.changed()); };
  }, [store, book.id]);

  // --- what is being written outlives the screen ---
  const draftKey = `draft:b${book.id}`;
  const restored = useRef(false); // the draft is on the screen
  const elsewhere = useRef(false); // or it belongs to a part of a long book that is not open: it stays until something else is written
  /** Its teachers, if they are others than the one of this lesson. */
  const whoOf = (d: Draft) => { const { teachers, lesson } = state.current, names = teachers.filter((t) => d.who?.some((id) => t.ids.includes(id))); return !names.length || (names.length === 1 && !!lesson && names[0]!.ids.includes(lesson)) ? null : d.who!; };
  useEffect(() => {
    if (restored.current) return;
    let live = true;
    void store.recall<Draft>(draftKey).then((d) => {
      if (!live) return;
      restored.current = true;
      const row = d ? rows.findIndex((r) => r.key === d.row && targetOf(r) === d.target) : -1;
      if (d && row < 0 && more) { elsewhere.current = true; if (!d.editing) setBody((typed) => typed || d.body); }
      if (!d || row < 0) return;
      if (state.current.chosen && !d.editing) { setBody((typed) => typed || d.body); setOwn(whoOf(d)); return; } // a word chosen meanwhile stays, with what was typed
      setChosen({ row, words: d.from === null || d.to === null ? null : { from: d.from, to: d.to } });
      setBody(d.body);
      setEditing(d.editing);
      setOwn(whoOf(d));
      void go(row, 150);
    });
    return () => { live = false; };
  }, [draftKey, rows, store, go]);
  const keep = useCallback(async () => {
    if (!restored.current) return;
    const row = chosen && rows[chosen.row];
    if (row && body.trim()) elsewhere.current = false; else if (elsewhere.current) return;
    const draft: Draft | null = row && body.trim() ? { target: targetOf(row), row: row.key, from: chosen.words?.from ?? null, to: chosen.words?.to ?? null, editing, body, who: own ?? (lesson ? [lesson] : null) } : null;
    await store.remember(draftKey, draft);
  }, [draftKey, chosen, body, editing, own, lesson, rows, store]);
  useEffect(() => { const timer = setTimeout(() => void keep(), 300); return () => clearTimeout(timer); }, [keep]);

  const addingKey = `draft:s${book.id}`, kept = useRef(false); // what was being added is on the screen again, or there was nothing
  useEffect(() => {
    if (kept.current) return;
    let live = true;
    void store.recall<AddingDraft>(addingKey).then((d) => {
      if (!live) return;
      kept.current = true;
      const row = d ? rows.findIndex((r) => r.key === d.row && targetOf(r) === d.target) : -1;
      if (!d || row < 0 || state.current.open) return; // a note on the book that was begun too stays under it
      setChosen({ row, words: d.from === null || d.to === null ? null : { from: d.from, to: d.to } });
      setAdding(d.adding); setOpen(true);
      void go(row, 150);
    });
    return () => { live = false; };
  }, [addingKey, rows, store, go]);
  useEffect(() => {
    const timer = setTimeout(() => {
      const row = chosen && rows[chosen.row];
      if (!kept.current || (adding && !row)) return;
      const draft: AddingDraft | null = row && adding && (adding.body.trim() || adding.typed.trim() || adding.said) ? { row: row.key, target: targetOf(row), from: chosen.words?.from ?? null, to: chosen.words?.to ?? null, adding } : null;
      void store.remember(addingKey, draft);
    }, 300);
    return () => clearTimeout(timer);
  }, [store, addingKey, rows, chosen, adding]);

  /** Without a teacher the words wait until it is said whose lesson it is. */
  const ready = useCallback(() => { if (state.current.lesson) write(); else setPick("lesson"); }, [write]);
  /** A new place to write about. What is typed stays, unless it was a saved note opened for editing. */
  const choose = useCallback((next: Chosen) => {
    if (state.current.editing) setBody("");
    setEditing(null); setSaved(null); setTop(null); setPick(null); setChosen(next);
    ready();
  }, [ready]);
  const close = useCallback(() => {
    wanted.current = false;
    if (state.current.editing) setBody("");
    if (state.current.editing || !state.current.body.trim()) setOwn(null);
    setChosen(null); setEditing(null); setSaved(null);
  }, []);
  const tap = useCallback((index: number, word: number) => {
    const s = state.current, row = rows[index]!, there = s.on.get(targetOf(row)) ?? NONE;
    setTop(null);
    const [closest] = notesAt(there, row.words, word), now = s.chosen?.row === index ? s.chosen : null, only = now?.words?.from === word && now.words.to === word;
    if (closest && now?.tapped !== word && !(only && now?.tapped === undefined)) {
      // its notes come up to read; the keyboard waits until the field is tapped
      wanted.current = false;
      if (s.editing) setBody("");
      setEditing(null); setSaved(null); setPick(null);
      setChosen({ row: index, words: locate(closest, row.words), tapped: word });
    } else choose({ row: index, words: only ? null : { from: word, to: word } });
  }, [rows, choose]);
  const see = useCallback((index: number) => { if (state.current.editing) setBody(""); wanted.current = false; setEditing(null); setSaved(null); setPick(null); setTop(null); setChosen({ row: index, words: null }); }, []);
  const slide = useCallback((index: number, words: Range, done: boolean) => {
    if (!done) { if (state.current.editing) setBody(""); setEditing(null); setSaved(null); setPick(null); setChosen({ row: index, words }); }
    else ready();
  }, [ready]);

  const row = chosen ? rows[chosen.row]! : null, bar = !!row && !!lesson && !pick && !open && !saved?.added;
  const whole = !!chosen && (!chosen.words || (chosen.words.from === 0 && chosen.words.to === row!.words.length - 1));
  const quote = row && !whole ? quoteOf(row.words, chosen!.words!) : "";
  const there = row ? on.get(targetOf(row)) ?? NONE : NONE, edited = editing ? notes.find((n) => n.id === editing) : undefined;
  /** What is noted here already, in the order it was written. */
  const entries = !row || editing ? NONE : [...(chosen!.tapped !== undefined ? notesAt(there, row.words, chosen!.tapped) : notesOnly(there, row.words, whole ? null : chosen!.words))].sort((a, b) => a.createdAt - b.createdAt);
  const tight = typing && (height < 760 || entries.length > 0); // the keyboard is up: the words of the book have to stay in sight
  const who = edited?.notebooks ?? own ?? (lesson ? [lesson] : []);

  // --- under whom ---
  const picked = pick && typeof pick === "object" ? notes.find((n) => n.id === pick.note) : undefined;
  const now = picked?.notebooks ?? (pick === "lesson" ? (lesson ? [lesson] : []) : who);
  /** One name for the note being written is the teacher from now on; several are for this note only. */
  const teach = async (ids: string[]) => {
    if (picked) return store.setNotebooks(picked.id, ids);
    if (ids.length > 1) return setOwn(ids);
    if (pick !== "lesson") setOwn(null);
    setLesson(ids[0]!);
  };
  const waited = !lesson, done = () => { setPick(null); if (waited && chosen) write(); };
  const add = async (name: string) => {
    const id = await store.start(book.id, name);
    if (picked) { await teach([...new Set([...now, id])]); return; }
    await teach([id]);
    done();
  };
  const save = async () => {
    const text = body.trim();
    if (!text || !row || !lesson || saving) return;
    setSaving(true); setFailed(false);
    try { await put(text, row); } catch (e) { console.error(e); setFailed(true); } // what was typed stays
    setSaving(false);
  };
  const put = async (text: string, row: Row) => {
    if (editing) {
      await store.editNote(editing, text);
      setBody(""); setEditing(null);
      return;
    }
    const words = whole ? null : chosen!.words;
    const id = await store.addNote({ notebooks: who, target: targetOf(row), from: words?.from ?? null, to: words?.to ?? null, quote: words ? quoteOf(row.words, words) : "", heading: headingOf(row.title, row.unit), body: text });
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined); // not every phone can
    setBody(""); setOwn(null); setChosen(null); setDeleted(null); setSaved({ id, names: nameOf(who) });
  };

  // --- a verse, hadith or saying that was mentioned here, with a note of its own ---
  const noun = row ? (row.unit && kindsOf(row.unit)[0] === "hadith" ? "hadith" : nounOf(row.unit)) : "text", names_ = nameOf(who);
  const mention = (kind: SaidKind) => { wanted.current = false; setSaved(null); setDeleted(null); setFailed(false); setAdding(begin(kind, adding)); setOpen(true); };
  const verse = useMemo(() => (editing || open ? null : verseWithin(body, row?.unit ?? null)), [body, row, editing, open]), seen = verse && verse.key !== notMeant && !there.some((n) => n.said?.key === verse.key) ? verse : null; // not when it was added here before
  /** What was written goes along: it is the note on the verse. */
  const addSeen = () => { if (seen) { setAdding({ ...withChoice({ ...begin("quran", null), typed: seen.name }, seen), body: body.trim() }); setBody(""); setFailed(false); setOpen(true); } };
  const shut = useCallback(() => { setOpen(false); setFailed(false); setAdding((a) => (a?.editing ? null : a)); }, []);
  const saveAdded = async () => {
    if (!adding?.said || !row || !lesson || saving) return;
    setSaving(true); setFailed(false);
    const { kind, key, words: typed } = adding.said, text = adding.body.trim(), said = { kind, key, words: typed }, words = whole ? null : chosen!.words;
    try {
      if (adding.editing) { await store.editNote(adding.editing, text, said, adding.choice); setAdding(null); setOpen(false); }
      else {
        const id = await store.addNote({ notebooks: who, target: targetOf(row), from: words?.from ?? null, to: words?.to ?? null, quote: words ? quote : "", heading: headingOf(row.title, row.unit), body: text, said, choice: adding.choice });
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
        setSaved({ id, names: names_, added: { adding, quote, noun } }); setAdding(null); setOpen(false); setDeleted(null);
        if (!body.trim()) setOwn(null);
      }
    } catch (e) { console.error(e); setFailed(true); } // what was typed stays
    setSaving(false);
  };
  const undoAdded = () => { void store.setDeleted(saved!.id, true); setAdding(saved!.added!.adding); setSaved(null); setOpen(true); };
  /** The text chosen last stays marked while it says what was saved; then it goes, unless a note on it was begun. */
  const done_ = saved?.added, wasAdded = useRef(false);
  useEffect(() => { if (!saved && !open && !adding && !body.trim() && wasAdded.current) { wasAdded.current = false; setChosen(null); } if (done_) wasAdded.current = true; }, [saved, done_, open, adding, body]);

  const hint = !!stored && !saved && !deleted;
  const activeSection = bar && row ? row.section.key : null;

  if (contents) return <Contents book={book} rows={rows} on={on} here={here?.key} onClose={() => setContents(false)} onOpen={(i) => { comeBackTo(i); close(); setContents(false); }} />;
  return (
    <Screen>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <View style={{ flex: 1 }}>
        <ReaderTop title={plainTitle(book.title, book.name)} about={teacher ? under([teacher.name]) : "Under whom do you study?"} read={read} page={page}
          open={top} onOpen={setTop} onContents={() => { setTop(null); if (more?.onContents) more.onContents(); else setContents(true); }} onWho={() => { setTop(null); setPick("lesson"); }} />
        <View style={{ flex: 1 }}>
          <FlashList {...props} extraData={{ on, others, mentions, names, chosen, page, activeSection, color }} ListHeaderComponent={more?.head} ListFooterComponent={more?.foot} onEndReached={more?.onEnd} onEndReachedThreshold={1}
            renderItem={({ item, index }) => (
              <WriteRow row={item} index={index} notes={on.get(targetOf(item)) ?? NONE} elsewhere={others.get(targetOf(item)) ?? NONE} names={names} dim={!!activeSection && activeSection !== item.section.key}
                mentions={mentions?.get(targetOf(item)) ?? NONE} above={rows[index - 1]} words={chosen?.row === index ? chosen.words : null}
                onTap={tap} onSlide={slide} onReveal={reveal} page={page}
                onSee={see} />
            )} />

          {!bar && !pick && !open && !saved?.added && (saved || deleted || hint) && <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, paddingTop: 40, paddingHorizontal: 20, paddingBottom: Math.max(insets.bottom, 16), pointerEvents: "box-none" }}>
            <Fade />
            {saved && <Animated.View entering={FadeInDown.duration(300)} accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 44 }}>
              <Animated.View entering={ZoomIn.springify().damping(12)}><TeacherStars names={saved.names} size={28} /></Animated.View><T as="smallStrong" style={{ flexShrink: 1 }}>{`Saved ${under(saved.names).replace(/^[UO]/, (c) => c.toLowerCase())}`}</T>
              <Button look="bare" onPress={() => { void store.setDeleted(saved.id, true); setSaved(null); }}>Undo</Button>
            </Animated.View>}
            {deleted && <Undo id={deleted} onDone={() => setDeleted(null)} />}
            {hint && <View style={{ pointerEvents: "none" }}><T as="strong" style={{ textAlign: "center", lineHeight: 24, paddingHorizontal: 12, paddingBottom: 12 }}>Tap on a word or slide across a text or a title to take a note</T></View>}
          </View>}
        </View>
          {open && adding && row && !pick && <AddText adding={adding} onChange={setAdding} onClose={shut} onSave={() => void saveAdded()} saving={saving} failed={failed} quote={quote} lang={row.lang} noun={noun} target={targetOf(row)}
            names={adding.editing ? nameOf(notes.find((n) => n.id === adding.editing)?.notebooks ?? []) : names_} onTeachers={() => setPick(adding.editing ? { note: adding.editing } : "new")}
            onDelete={() => { void store.setDeleted(adding.editing!, true); setDeleted(adding.editing); setAdding(null); setOpen(false); setChosen(null); }} />}
        </View>
        {saved?.added && !pick && (
          <Animated.View entering={SlideInDown.duration(260)} style={{ ...sheet, backgroundColor: color.card, paddingHorizontal: 20, paddingTop: 20, paddingBottom: Math.max(insets.bottom, 16) }}>
            <SavedText said={saved.added.adding.said!} noted={!!saved.added.adding.body.trim()} noun={saved.added.noun} quote={saved.added.quote} names={saved.names} onUndo={undoAdded}
              onSee={() => { const { said } = saved.added!.adding, id = saved.id; setSaved(null); router.push(said!.key ? `/text/${encodeURIComponent(said!.key)}` : `/choose/${id}`); }}
              onGoOn={body.trim() ? () => { setSaved(null); write(); } : undefined} />
          </Animated.View>
        )}

        {bar && deleted && <Undo id={deleted} onDone={() => setDeleted(null)} />}
        {bar && row && (
          <Animated.View entering={SlideInDown.duration(260)} style={{ ...sheet, backgroundColor: color.card, paddingHorizontal: 20, paddingTop: 10, paddingBottom: Math.max(insets.bottom, 16) }}>
            <View style={{ flexDirection: "row", alignItems: "center", minHeight: 44, gap: 4, marginBottom: 8 }}>
              <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8 }} accessibilityLiveRegion="polite">
                <T as="smallStrong" tone={color.accent}>{editing ? "Edit note" : whole ? `Whole ${nounOf(row.unit)}` : chosen!.words!.from === chosen!.words!.to ? "Word" : "Phrase"}</T>
                <Quote text={quote} lang={row.lang} />
              </View>
              {editing && <Button look="bare" tone={color.accent} onPress={() => { void store.setDeleted(editing, true); setDeleted(editing); setBody(""); setEditing(null); setChosen(null); }}>Delete</Button>}
              <IconButton icon="close" label="Close" fill="transparent" tone={color.soft} style={{ marginRight: -12 }} onPress={close} />
            </View>
            {failed && <T as="small" tone={color.accent} accessibilityLiveRegion="polite" style={{ paddingBottom: 8 }}>Your note couldn't be saved. Try again.</T>}
            {entries.length > 0 && !(typing && height < 760) && <ScrollView keyboardShouldPersistTaps="handled" style={{ flexGrow: 0, maxHeight: height * (typing ? 0.14 : 0.36), marginBottom: 12 }}>
              {entries.map((n) => <Entry key={n.id} note={n} lang={row.lang} quote={n.quote && n.from !== null && locate(n, row.words) && quoteOf(row.words, locate(n, row.words)!) !== quote ? n.quote : ""}
                onEdit={() => { if (n.said) { setAdding({ kind: n.said.kind, typed: n.said.words, said: n.said, choice: null, body: n.body, editing: n.id }); setChosen({ row: chosen!.row, words: locate(n, row.words) }); setFailed(false); setOpen(true); return; } setEditing(n.id); setBody(n.body); setChosen({ row: chosen!.row, words: locate(n, row.words) }); write(); }} onTeachers={() => setPick({ note: n.id })} />)}
            </ScrollView>}
            <TextInput ref={fieldRef} multiline value={body} onChangeText={setBody} onFocus={() => setTyping(true)} onBlur={() => setTyping(false)} textAlignVertical="top" accessibilityLabel="Your note"
              placeholder="What did you learn?" placeholderTextColor={color.soft}
              style={[type.body, { minHeight: 56, maxHeight: 128, color: color.ink, backgroundColor: color.sunk, borderRadius: 28, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 16 }]} />
            {seen ? (
              <View accessibilityLiveRegion="polite" style={{ marginTop: 12, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 20, backgroundColor: color.accentTint }}>
                <View style={{ flexDirection: "row", gap: 12 }}><Icon name="book" tone={color.accent} /><T as="small" style={{ flex: 1 }}><T as="smallStrong">{`You wrote a verse: ${seen.name}.`}</T> Keep this note with the verse too?</T></View>
                <View style={{ flexDirection: "row", gap: 8, paddingTop: 10 }}><Button look="light" style={{ flex: 1 }} onPress={() => setNotMeant(seen.key)}>No, only text</Button><Button look="light" tone={color.accent} style={{ flex: 1 }} onPress={addSeen}>Yes, with it</Button></View>
              </View>
            ) : !editing && (
              <View style={{ paddingTop: 10 }}>
                {!tight && <T as="small" tone={color.soft} style={{ paddingBottom: 8 }}>{isAlone(names_) ? "Another text comes to mind? Add it here." : "Did the teacher mention another text? Add it here."}</T>}
                <View style={{ flexDirection: "row", gap: 8 }}>{([["quran", "Qur’an", "book"], ["hadith", "Hadith", "speech"], ["saying", "Saying", "person"]] as const).map(([kind, name, icon]) => (
                  <Button key={kind} look="tint" icon={tight ? "plus" : icon} label={`Add a ${kind === "quran" ? "verse of the Qur’an" : kind}`} style={{ flex: 1, paddingHorizontal: 8 }} onPress={() => mention(kind)}>{name}</Button>))}</View>
              </View>
            )}
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingTop: 12 }}>
              <Pressable accessibilityRole="button" accessibilityLabel={`${under(nameOf(who))}. Change or add a teacher`} onPress={() => setPick(editing ? { note: editing } : "new")} style={({ pressed }) => ({ flex: 1, minHeight: 56, flexDirection: "row", alignItems: "center", gap: 8, opacity: pressed ? 0.6 : 1 })}>
                <TeacherStars names={nameOf(who)} size={32} />
                <T as="smallStrong" style={{ flexShrink: 1 }} numberOfLines={3}>{under(nameOf(who))}</T><Icon name="down" size={16} />
              </Pressable>
              <Button look="main" big disabled={!body.trim()} busy={saving} onPress={() => void save()}>Save</Button>
            </View>
          </Animated.View>
        )}
        {pick && (pick === "lesson" || pick === "new" || picked) && (
          <ChooseTeacher title={pick === "lesson" ? "Who are you studying with?" : "Who taught you this?"} teachers={teachers} chosen={now} onClose={done} onAdd={add}
            hint={pick === "lesson" ? "New notes are kept under this name." : now.length < 2 ? "Tap a name to change. Learned it from both? Tap Also." : picked ? "This note is kept under each of them." : `Only this note. The next one is under ${namesOf(nameOf(lesson ? [lesson] : []))} again.`}
            onOnly={(t) => { void teach([t.id]); done(); }}
            {...(pick !== "lesson" && { onAlso: (t: Teacher) => void teach([...now, t.id]), onLeave: (t: Teacher) => void teach(now.filter((id) => !t.ids.includes(id))) })} />
        )}
      </KeyboardAvoidingView>
      {top && <PageSheet page={page} onPage={onPage} onClose={() => setTop(null)} />}
    </Screen>
  );
}

/** A note that is there already, over the field for the next one. */
function Entry({ note, quote, lang, onEdit, onTeachers }: { note: Note; /** Its words, when it is on more than was tapped */ quote: string; lang: string; onEdit: () => void; onTeachers: () => void }) {
  const color = useColor();
  return (
    <View style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: color.line }}>
      <Quote text={quote} lang={lang} />
      {note.said && <View style={{ paddingVertical: 8 }}><SaidCard said={note.said} label={saidBy(note.said, note.teachers)} /></View>}
      <View style={{ flexDirection: "row", gap: 4 }}>
        <T style={{ flex: 1, paddingTop: 4 }} selectable>{note.body}</T>
        <IconButton icon="edit" label="Edit note" fill="transparent" tone={color.soft} style={{ marginTop: -6, marginBottom: -10 }} onPress={onEdit} />
      </View>
      <NoteMeta note={note} onTeachers={onTeachers} />
    </View>
  );
}
/** Long quotes show how they begin and end: cutting Arabic off mid-line breaks its letters. */
function Quote({ text, lang }: { text: string; lang: string }) {
  const color = useColor(), words = text.split(" ");
  if (!text) return null;
  return <Text style={[script(lang, lang === "ur" ? 14 : 19), { color: color.accent, flexShrink: 1, textAlign: "left" }]}>{words.length < 5 ? text : `${words.slice(0, 2).join(" ")} … ${words.at(-1)}`}</Text>;
}

interface WriteRowProps {
  row: Row; index: number; notes: Note[]; /** Written in other books on the same text */ elsewhere: Note[]; /** That only mention this text */ mentions: Note[]; names: Map<number, string> | undefined; dim: boolean; above: Row | undefined; words: Range | null; page: Page;
  onTap: (row: number, word: number) => void; onSlide: (row: number, words: Range, done: boolean) => void; onReveal: (y: number, height: number) => void; onSee: (row: number) => void;
}
function WriteRow({ row, index, notes, elsewhere, mentions, names, dim, above, words: lit, page, onTap, onSlide, onReveal, onSee }: WriteRowProps) {
  const color = useColor(), marks = useMemo(() => marksOf(notes, row.words), [notes, row]), whole = notes.filter((n) => n.from === null);
  const look = useMemo<Look>(() => ({ noted: marks.words, whole: marks.whole, lit, studying: false }), [marks, lit?.from, lit?.to]);
  const tap = useCallback((w: number) => onTap(index, w), [onTap, index]);
  const slide = useCallback((w: Range, done: boolean) => onSlide(index, w, done), [onSlide, index]);
  return (
    <RowView row={row} above={above} page={page} look={look} onTap={tap} onSlide={slide} onReveal={onReveal} dim={dim}>
      {whole.length > 0 && <Button look="bare" tone={color.accent} style={{ alignSelf: row.lang === "en" ? "flex-start" : "flex-end", paddingHorizontal: 0 }} onPress={() => onSee(index)}>{`${count(whole.length, "note")} on the whole ${nounOf(row.unit)}`}</Button>}
      {elsewhere.length > 0 && <AlsoNoted notes={elsewhere} row={row} names={names} onReveal={onReveal} />}
      {mentions.length > 0 && <Mentioned notes={mentions} row={row} names={names} onReveal={onReveal} />}
    </RowView>
  );
}
