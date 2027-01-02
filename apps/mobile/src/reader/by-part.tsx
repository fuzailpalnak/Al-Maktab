import type { StudySection } from "@almaktab/contracts";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { Linking, View } from "react-native";
import type { ShamelaBook } from "../data/store.ts";
import { useShamela, useStore, useStored } from "../data/use.tsx";
import { shownRows, type Note, type Row, type Teacher } from "../study/model.ts";
import { plainTitle } from "../study/names.ts";
import { pageOfKey, SHAMELA } from "../study/shamela.ts";
import { Chapters } from "../ui/chapters.tsx";
import { StarSpinner, Working } from "../ui/loading.tsx";
import { Button, Header, T } from "../ui/parts.tsx";
import { Screen } from "../ui/screen.tsx";
import { useColor, type Page } from "../ui/theme.ts";
import { Write } from "./write.tsx";

/** What the reader of a book of Shamela has besides the text. */
export interface More {
  /** Over the first row, and under the last */ head?: ReactElement; foot: ReactElement;
  /** How far into the book a section is, 0 to 1. Not of a book that is here whole */ far: (section: StudySection) => number | undefined;
  /** The last rows are near */ onEnd?: () => void;
  /** Its own contents, which show what is on the phone */ onContents?: () => void;
  /** To a row that is in a part which is not open */ onGo?: (row: string) => void;
}
/** Shamela asks to be named where its texts are used. */
export function Source({ id }: { id: number }) {
  const color = useColor();
  return <T as="small" tone={color.soft} style={{ textAlign: "center", paddingTop: 32, paddingHorizontal: 20 }}>Text from <T as="small" tone={color.accent} accessibilityRole="link" style={{ textDecorationLine: "underline" }} onPress={() => void Linking.openURL(`https://shamela.ws/book/${id - SHAMELA}`)}>Shamela</T></T>;
}
export const wholeOf = (id: number): More => ({ foot: <Source id={id} />, far: () => undefined });

/** A place in the book: a page of Shamela, and on it a title or a row. */
interface Place { page: number; title?: string; key?: string }
const placeOf = (key: string | null): Place | null => { const page = key && pageOfKey(key); return page ? { page, key } : null; };

interface Props { book: ShamelaBook; notes: Note[]; teachers: Teacher[]; notebook: string | null; /** Key of a row or a text */ start: string | null; page: Page; onPage: (page: Page) => void }
/** A long book of Shamela: its contents, and the chapter that is chosen. A chapter comes to the phone when it is opened. */
export function ByPart({ start, book: given, ...others }: Props) {
  const [book] = useState(given), props = { ...others, book }; // the store hands out a new copy after every change; the pages opened from the first one stay
  const router = useRouter(), shamela = useShamela(), [place, setPlace] = useState(() => placeOf(start)), [contents, setContents] = useState(!place), [opened, setOpened] = useState(0);
  const parts = useStored((s) => s.parts(props.book.id), [props.book.id]);
  const open = useCallback((to: Place) => { setPlace(to); setContents(false); setOpened((n) => n + 1); }, []);
  if (!parts) return <Screen>{null}</Screen>;
  if (contents || !place) return <Chapters book={props.book} parts={parts} here={place?.page ?? null} onOpen={(to, end) => { open(to); void shamela.pages(book.id, to.page, end); }} onClose={() => (place ? setContents(false) : router.canGoBack() ? router.back() : router.replace("/"))} />;
  const nth = Math.max(0, parts.findLastIndex((p) => p.page <= place.page));
  return <Reading key={opened} {...props} place={place} nth={nth} last={parts.length - 1} onPlace={open} earlier={nth ? parts[nth - 1]!.page : null}
    onContents={(now) => { if (now) setPlace(now); setContents(true); setOpened((n) => n + 1); }} />;
}

interface ReadingProps extends Omit<Props, "start"> { place: Place; /** The part it is in */ nth: number; /** The last part of the book */ last: number; earlier: number | null; onPlace: (place: Place) => void; onContents: (now: Place | null) => void }
/** From one part on; the next ones follow by themselves while reading. */
function Reading({ book, notes, place, nth, last, earlier, onPlace, onContents, ...props }: ReadingProps) {
  const store = useStore(), shamela = useShamela(), color = useColor(), router = useRouter();
  const [text, setText] = useState<{ sections: StudySection[]; rows: Row[]; next: number }>({ sections: [], rows: [], next: nth });
  const [failed, setFailed] = useState(""), busy = useRef(false), live = useRef(true), noted = useRef(notes);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const get = useCallback(async (which: number) => {
    if (busy.current || which > last) return;
    busy.current = true; setFailed("");
    try {
      let sections = await store.partOf(book.id, which);
      if (!sections) { await shamela.part(book.id, which); sections = await store.partOf(book.id, which); }
      if (!sections) throw new Error("These pages could not be opened. Try again.");
      const rows = shownRows({ ...book, sections }, new Set(noted.current.map((n) => n.target)));
      if (live.current) setText((t) => ({ sections: [...t.sections, ...sections], rows: [...t.rows, ...rows], next: which + 1 }));
    } catch (e) { if (live.current) setFailed((e as Error).message); }
    busy.current = false;
  }, [store, shamela, book, last]);
  useEffect(() => void get(nth), [get, nth]);
  const { sections, rows, next } = text;
  const whole = useMemo(() => ({ ...book, sections }), [book, sections]);
  const more = useMemo<More>(() => ({
    far: (s) => s.page / book.pageCount,
    onEnd: () => { if (!failed) void get(next); },
    onContents: () => { void store.recall<string>(`place:${book.id}`).then((key) => onContents(placeOf(key))); },
    onGo: (row) => { const to = placeOf(row); if (to) onPlace(to); },
    ...(earlier !== null && { head: <View style={{ alignItems: "center", paddingTop: 8 }}><Button look="bare" icon="up" onPress={() => onPlace({ page: earlier })}>Earlier pages</Button></View> }),
    foot: next > last ? <Source id={book.id} /> : (
      <View style={{ alignItems: "center", paddingTop: 32, paddingHorizontal: 20, gap: 8 }}>
        {failed ? <><T as="small" tone={color.soft} style={{ textAlign: "center" }}>{failed}</T><Button look="tint" onPress={() => void get(next)}>Try again</Button></> : <Working>Getting the next pages…</Working>}
        <Source id={book.id} />
      </View>
    ),
  }), [book, next, last, failed, earlier, get, store, color, onContents, onPlace]);

  if (!rows.length) return (
    <Screen>
      <Header title={plainTitle(book.title, book.name)} />
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 32, gap: 16 }} accessibilityLiveRegion="polite">
        {!failed && <StarSpinner />}
        {!!place.title && <T as="title" name>{place.title}</T>}
        <T tone={color.soft} style={{ textAlign: "center" }}>{failed || "Getting these pages…"}</T>
        {!!failed && <View style={{ flexDirection: "row", gap: 12 }}><Button onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}>Back</Button><Button look="tint" onPress={() => void get(nth)}>Try again</Button></View>}
      </View>
    </Screen>
  );
  return <Write book={whole} rows={rows} start={startOf(rows, place)} more={more} {...props} />;
}
/** The row to open at: the one asked for, or the title, or the first on that page. */
function startOf(rows: Row[], { page, title, key }: Place): string | null {
  const pageOf = (r: Row) => r.unit?.page ?? r.section.page;
  return (rows.find((r) => key && (r.key === key || r.unit?.key === key)) ?? rows.find((r) => !r.unit && r.section.page === page && r.section.title.ar === title)
    ?? rows.find((r) => pageOf(r) >= page))?.key ?? null;
}
