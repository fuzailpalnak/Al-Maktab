import type { BookDetail, TocEntry, Topic } from "@almaktab/contracts";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router";
import { useBook, usePage, useTopic } from "../api.ts";
import { Sheet } from "../components/frame.tsx";
import { Failed, isMissing, NotFound } from "../components/messages.tsx";
import { layOut, partOf, partOfPage, type Item } from "../lib/passages.ts";
import { saveProgress, topicPath } from "../lib/progress.ts";
import { settings } from "../lib/settings.ts";
import { plainTitle, sectionAt, titles } from "../lib/text.ts";
import { ContentsList, Display, PageJump, Switch, Translations } from "../reader/controls.tsx";
import { BlockText, Notes, Passage, type Reading } from "../reader/part-text.tsx";
import { PrintedPage } from "../reader/printed-page.tsx";

const Waiting = ({ error, retry }: { error: Error | null; retry: () => void }) =>
  <Sheet name="reader" at="books">{error && <Failed what="The text" retry={retry} />}</Sheet>;

/** /books/9/5: a printed page. Leads to the topic that is read there. */
export function PageScreen({ id, page }: { id: number; page: number }) {
  const { state, hash } = useLocation();
  const { data: book, error: noBook, retry: again } = useBook(id);
  const { data, error, retry } = usePage(id, page);
  if (isMissing(noBook)) return <NotFound what="This book" />;
  if (isMissing(error)) return <NotFound what="This page" />;
  if (!book || !data) return <Waiting error={noBook ?? error} retry={noBook ? again : retry} />;
  const found = data.pages[0]!;
  const block = found.blocks.find((b) => `#b${b.id}` === hash);
  const section = block?.sectionId ?? found.section?.id ?? sectionAt(book.toc, page)?.id ?? 0;
  return <Navigate replace to={`${topicPath(id, section)}${block ? hash : `#p${page}`}`} state={state} />;
}

/** /books/9/topics/5/2: a topic, or a part of a long one. */
export function ReaderScreen({ id, section, part }: { id: number; section: number; part: number }) {
  const { data: book, error: noBook, retry: again } = useBook(id);
  const { data: topic, error, retry } = useTopic(id, section);
  if (isMissing(noBook)) return <NotFound what="This book" />;
  if (isMissing(error)) return <NotFound what="This topic" />;
  if (!book || !topic) return <Waiting error={noBook ?? error} retry={noBook ? again : retry} />;
  return <Reader book={book} topic={topic} asked={part} />;
}

const STAY = 4000; // a part counts as read after this long, so passing by does not lose the reader's place

function Reader({ book, topic, asked }: { book: BookDetail; topic: Topic; asked: number }) {
  const laid = useMemo(() => layOut(topic), [topic]);
  const { hash, state } = useLocation();
  const [, kind, aim] = /^#([bp])(\d+)$/.exec(hash) ?? [];
  const target = kind === "b" ? Number(aim) : null;
  const at = target !== null ? partOf(laid, target) : kind === "p" ? partOfPage(laid, Number(aim)) : Math.min(asked, laid.parts.length) - 1;
  const items = laid.parts[at]!;
  const page = items[0]?.page ?? laid.title?.page ?? 1;

  const s = settings.use();
  const navigate = useNavigate();
  const [printed, setPrinted] = useState(false);
  const [panel, setPanel] = useState<"contents" | "display" | null>(null);
  const [lit, setLit] = useState<number | null>(null);
  const name = plainTitle(book.title, book.name);
  const place = book.topics.indexOf(topic.id);
  const entry = book.toc.find((e) => e.id === topic.id);
  const reading: Reading = { bookId: book.id, topic: topic.id, harakat: s.harakat, target, lit, light: setLit };
  const has = (lang: string) => topic.blocks.some((b) => b.lang === lang);

  // the books were extracted again while this one was open: old and new ids do not mix
  useEffect(() => { if (topic.edition !== book.edition) window.location.reload(); }, [topic, book]);
  useEffect(() => {
    const read = setTimeout(() => saveProgress(book.id, { page, topic: topic.id, part: at + 1 }), STAY);
    return () => clearTimeout(read);
  }, [book.id, topic.id, at, page]);
  useTopic(book.id, at + 1 === laid.parts.length ? book.topics[place + 1] ?? null : null); // ready before it is asked for

  useLayoutEffect(() => {
    if (target !== null) document.getElementById(`b${target}`)?.scrollIntoView({ block: "center" });
  }, [target, topic]);

  // --- keep the passage being read in place when the text changes ---
  const list = useRef<HTMLElement>(null);
  const text = `${s.ur} ${s.en} ${s.harakat} ${s.size}`;
  const drawn = useRef({ text, reading: [] as { el: Element; top: number }[] });
  if (drawn.current.text !== text) {
    // the page still shows the old text here
    const seen = [...list.current?.querySelectorAll(".block, .passage") ?? []].map((el) => ({ el, box: el.getBoundingClientRect() }))
      .filter(({ box }) => box.bottom > 80 && box.top < innerHeight).sort((a, b) => b.box.top - a.box.top || a.box.height - b.box.height);
    const upper = seen.filter(({ box }) => box.top <= 80);
    drawn.current = { text, reading: [...upper, ...seen.reverse()].map(({ el, box }) => ({ el, top: box.top })) };
  }
  useLayoutEffect(() => {
    const kept = window.scrollY > 8 && drawn.current.reading.find(({ el }) => el.isConnected);
    if (kept) window.scrollBy({ top: kept.el.getBoundingClientRect().top - kept.top, behavior: "instant" });
    drawn.current.reading = [];
  }, [text]);

  useEffect(() => {
    if (!panel) return;
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") setPanel(null); };
    addEventListener("keydown", close);
    return () => removeEventListener("keydown", close);
  }, [panel]);
  const toggle = (which: "contents" | "display") => () => setPanel(panel === which ? null : which);

  const contents = <>
    <PageJump now={page} last={book.pageCount} go={(p) => { setPanel(null); navigate(`/books/${book.id}/${p}`); }} />
    <ContentsList toc={book.toc} here={topic.id} go={(id) => { setPanel(null); navigate(topicPath(book.id, id)); }} />
  </>;
  const display = <Display>{book.hasPdf && <Switch on={printed} onClick={() => setPrinted(!printed)}>Printed page</Switch>}</Display>;
  const translations = <Translations ur={has("ur")} en={has("en")} />;
  const label = entry ? plainTitle(entry.title) : "Opening";

  return (
    <Sheet name="reader" at="books" title={`${label}, ${name}`}>
      <div className="gutter desk"><div>
        <div className="stack">
          {(state as { search?: boolean } | null)?.search && <button className="tap red" onClick={() => navigate(-1)}>Results</button>}
          <button className="tap" aria-expanded={panel === "contents"} onClick={toggle("contents")}>Contents</button>
        </div>
        {translations}
        <div className="stack">
          <button className="tap" aria-expanded={panel === "display"} onClick={toggle("display")}>Display</button>
          {panel === "display" && display}
        </div>
      </div></div>

      <main ref={list} className="topic" style={{ "--k": s.size, "--size": s.size } as React.CSSProperties}>
        <p className="of"><Link className="tap" to={`/books/${book.id}`}>{name}</Link></p>
        {at === 0 ? (
          <header className="opening">
            <p className="count"><span>Topic {place + 1} of {book.topics.length}</span><span>{pages(items, page)}</span></p>
            {chapters(book.toc, topic.id, laid.leading).map((c) => <Title key={c.id} entry={c} />)}
            {laid.title ? <h1 lang={laid.title.lang === "en" ? "ur-Latn" : laid.title.lang === "ar" ? "ar" : "ur"} dir={laid.title.dir}><BlockText block={laid.title} harakat={s.harakat} light={setLit} /></h1>
              : <h1>{label}</h1>}
            {laid.roman && s.en && <p className="roman" lang="ur-Latn">{laid.roman.text}</p>}
          </header>
        ) : (
          <header className="further">
            <p className="count"><span>Part {at + 1} of {laid.parts.length}</span><span>{pages(items, page)}</span></p>
            {entry ? <Title entry={entry} head /> : <h1>{label}</h1>}
          </header>
        )}
        {at === 0 && <Notes notes={topic.blocks.filter((b) => !laid.parts.some((p) => p.some((i) => !i.lost && i.unit.blocks.includes(b)))).flatMap((b) => laid.notes.get(b.id) ?? [])} {...reading} />}
        {printed && book.hasPdf ? printedPages(items).map((p) => <Printed key={p} book={book} page={p} />)
          : items.map((i) => (i.lost ? <Printed key={`p${i.page}`} book={book} page={i.page} />
            : <Passage key={i.unit.blocks[0]!.id} unit={i.unit} notes={laid.notes} shown={shownOf(s.ur, s.en)} {...reading} />))}
        <Onward book={book} topic={topic.id} part={at + 1} parts={laid.parts.length} />
      </main>

      {panel === "contents" && <nav className="panel desk" aria-label="Contents"><div data-scrolls>
        <button className="tap mute" onClick={() => setPanel(null)}>Close</button>
        {contents}
      </div></nav>}

      <div className="bar">
        {panel === "contents" && <section className="sheet-up" data-scrolls aria-label="Contents">{contents}</section>}
        {panel === "display" && <section className="sheet-up" aria-label="Display">{display}</section>}
        <nav aria-label="Reader">
          <button aria-expanded={panel === "contents"} onClick={toggle("contents")}>Contents</button>
          {translations}
          <button aria-expanded={panel === "display"} onClick={toggle("display")}>Display</button>
        </nav>
      </div>
    </Sheet>
  );
}

const SHOWN = [{ ur: false, en: false }, { ur: true, en: false }, { ur: false, en: true }, { ur: true, en: true }];
/** The same object for the same choice, so that passages are not drawn again for nothing. */
const shownOf = (ur: boolean, en: boolean) => SHOWN[(ur ? 1 : 0) + (en ? 2 : 0)]!;

function printedPages(items: Item[]): number[] {
  const all = items.flatMap((i) => (i.lost ? [i.page] : i.unit.blocks.flatMap((b) => Array.from({ length: b.pageEnd - b.page + 1 }, (_, n) => b.page + n))));
  return [...new Set(all)].sort((a, b) => a - b);
}
function pages(items: Item[], first: number): string {
  const last = printedPages(items).at(-1) ?? first;
  return last > first ? `Pages ${first}–${last}` : `Page ${first}`;
}

/** The chapters a topic stands in, and those that are only a title and begin with it. */
function chapters(toc: TocEntry[], topic: number, leading: number[]): TocEntry[] {
  const ids = new Set(leading);
  for (let e = toc.find((t) => t.id === topic); e?.parentId;) {
    ids.add(e.parentId);
    const up: number = e.parentId;
    e = toc.find((t) => t.id === up);
  }
  return toc.filter((t) => ids.has(t.id));
}

function Title({ entry, head = false }: { entry: TocEntry; head?: boolean }) {
  const { script, roman } = titles(entry.title);
  const Tag = head ? "h1" : "p";
  return script ? <Tag className="chapter" lang={script.lang} dir="rtl">{script.text}</Tag> : <Tag className="chapter" lang="ur-Latn">{roman}</Tag>;
}

function Printed({ book, page }: { book: BookDetail; page: number }) {
  return <div className="passage"><div className="block">{book.hasPdf ? <PrintedPage bookId={book.id} page={page} /> : <p className="mute">The text of page {page} could not be read.</p>}</div></div>;
}

/** The end of a part: on to the rest of the topic, or to the next one. */
function Onward({ book, topic, part, parts }: { book: BookDetail; topic: number; part: number; parts: number }) {
  const at = book.topics.indexOf(topic);
  const name = (id: number | undefined) => book.toc.find((e) => e.id === id);
  const next = book.topics[at + 1], before = book.topics[at - 1];
  const nextEntry = name(next);
  return (
    <nav className="onward" aria-label="Topics">
      {part < parts ? <Link className="next" to={topicPath(book.id, topic, part + 1)}><span className="red">Continue this topic</span><span>Part {part + 1} of {parts}</span></Link>
        : next !== undefined && nextEntry ? <Link className="next" to={topicPath(book.id, next)}><span className="red">Next topic</span><Title entry={nextEntry} /></Link>
          : <p className="next mute">The end of the book</p>}
      {part > 1 ? <Link className="tap mute" to={topicPath(book.id, topic, part - 1)}>Back to part {part - 1}</Link>
        : before !== undefined && <Link className="tap mute" to={topicPath(book.id, before)}>Previous topic</Link>}
    </nav>
  );
}
