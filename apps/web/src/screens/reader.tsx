import type { BookDetail, TocEntry, Topic } from "@almaktab/contracts";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router";
import { List, Search, Type } from "lucide-react";
import { paths, renew, useBook, usePage, useTopic } from "../api.ts";
import { Named, ReaderSheet } from "../components/frame.tsx";
import { Failed, isMissing, NotFound } from "../components/messages.tsx";
import { InBookSearch } from "../components/search-field.tsx";
import { layOut, partOf, partOfPage, type Item } from "../lib/passages.ts";
import { saveProgress, topicPath } from "../lib/progress.ts";
import { settings } from "../lib/settings.ts";
import { levelOf, plainTitle, sectionAt, titles } from "../lib/text.ts";
import { ContentsList, Display, Drawer, PageJump, Toggle, Translations } from "../reader/controls.tsx";
import { BlockText, Notes, Passage, type Reading } from "../reader/part-text.tsx";
import { noteLinks } from "../reader/note-links.ts";
import { PrintedPage } from "../reader/printed-page.tsx";

const Waiting = ({ error, retry }: { error: Error | null; retry: () => void }) =>
  <ReaderSheet>{error && <Failed what="The text" retry={retry} />}</ReaderSheet>;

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
  const [panel, setPanel] = useState<"contents" | "display" | "search" | null>(null);
  const name = plainTitle(book.title, book.name);
  const place = book.topics.indexOf(topic.id);
  const entry = book.toc.find((e) => e.id === topic.id);
  const reading: Reading = { bookId: book.id, topic: topic.id, harakat: s.harakat, target };
  const has = (lang: string) => topic.blocks.some((b) => b.lang === lang);

  useEffect(() => () => noteLinks.click(null), [topic, at]);
  // the books were extracted again while this one was open: old and new ids do not mix
  // (a plain reload would get the browser's old copy again, and reload for as long as it is kept)
  useEffect(() => {
    if (topic.edition !== book.edition) renew(paths.book(book.id), paths.topic(book.id, topic.id)).then(() => window.location.reload(), () => {});
  }, [topic, book]);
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
  const text = `${s.ur} ${s.en} ${s.harakat} ${s.size} ${s.leading}`;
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

  // "/" and the browser's own find key search the book; pressed again inside the search, the find key is the browser's
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      const find = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "f";
      const slash = e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey;
      if ((!find && !slash) || (e.target as Element).closest?.("input, dialog") || document.querySelector("dialog[open]")) return;
      e.preventDefault();
      setPanel("search");
    };
    addEventListener("keydown", press);
    return () => removeEventListener("keydown", press);
  }, []);
  const popover = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (panel !== "display") return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setPanel(null); };
    const press = (e: PointerEvent) => { if (!popover.current?.contains(e.target as Node)) setPanel(null); };
    addEventListener("keydown", key);
    addEventListener("pointerdown", press);
    return () => { removeEventListener("keydown", key); removeEventListener("pointerdown", press); };
  }, [panel]);
  const close = () => setPanel(null);
  const label = entry ? plainTitle(entry.title) : "Opening";

  return (
    <ReaderSheet title={`${label}, ${name}`} where={<>
      <span aria-hidden="true">/</span><Link className="which" to={`/books/${book.id}`}><Named title={book.title} name={book.name} /></Link>
      <span className="mono">· Topic {place + 1}</span>
    </>}>
      <nav className="rail" aria-label="Reader"><div>
        {(state as { search?: boolean } | null)?.search && <button className="tool results-link" onClick={() => navigate(-1)}>← Results</button>}
        <button className="tool" aria-haspopup="dialog" onClick={() => setPanel("contents")}><List size={16} strokeWidth={1.5} aria-hidden="true" />Contents</button>
        <Translations ur={has("ur")} en={has("en")} />
        <div className="display-tool" ref={popover}>
          <button className="tool" aria-expanded={panel === "display"} onClick={() => setPanel(panel === "display" ? null : "display")}><Type size={16} strokeWidth={1.5} aria-hidden="true" />Display</button>
          {panel === "display" && <section className="popover" aria-label="Display">
            <Display>{book.hasPdf && <Toggle on={printed} onClick={() => setPrinted(!printed)}>Show the pages as printed</Toggle>}</Display>
          </section>}
        </div>
        <button className="tool" aria-haspopup="dialog" onClick={() => setPanel("search")}><Search size={16} strokeWidth={1.5} aria-hidden="true" />Search</button>
      </div></nav>

      <main ref={list} className="topic" data-leading={s.leading} style={{ "--size": s.size } as React.CSSProperties}>
        <header className="opening">
          <p className="count mono"><span>{at === 0 ? `Topic ${place + 1} of ${book.topics.length}` : `Part ${at + 1} of ${laid.parts.length}`}</span><span>{pages(items, page)}</span></p>
          {chapters(book.toc, topic.id, laid.leading).map((c) => <Title key={c.id} entry={c} level={levelOf(book.toc, c.id)} />)}
          {at === 0 && laid.title ? <h1 className={`l${levelOf(book.toc, topic.id)}`} lang={laid.title.lang === "en" ? "ur-Latn" : laid.title.lang === "ar" ? "ar" : "ur"} dir={laid.title.dir}><BlockText block={laid.title} harakat={s.harakat} /></h1>
            : entry ? <Title entry={entry} level={levelOf(book.toc, topic.id)} head /> : <h1 className="l1">{label}</h1>}
          {at === 0 && laid.roman && s.en && <p className="roman" lang="ur-Latn">{laid.roman.text}</p>}
        </header>
        {at === 0 && <Notes notes={topic.blocks.filter((b) => !laid.parts.some((p) => p.some((i) => !i.lost && i.unit.blocks.includes(b)))).flatMap((b) => laid.notes.get(b.id) ?? [])} {...reading} />}
        {printed && book.hasPdf ? printedPages(items).map((p) => <Printed key={p} book={book} page={p} />)
          : items.map((i) => (i.lost ? <Printed key={`p${i.page}`} book={book} page={i.page} />
            : <Passage key={i.unit.blocks[0]!.id} unit={i.unit} notes={laid.notes} shown={shownOf(s.ur, s.en)} {...reading} />))}
        <Onward book={book} topic={topic.id} part={at + 1} parts={laid.parts.length} />
      </main>

      {panel === "contents" && <Drawer name="drawer" label="Contents" close={close}>
        <PageJump now={page} last={book.pageCount} go={(p) => { close(); navigate(`/books/${book.id}/${p}`); }} />
        <ContentsList toc={book.toc} here={topic.id} go={(id) => { close(); navigate(topicPath(book.id, id)); }} />
      </Drawer>}
      {panel === "search" && <Drawer name="find" label="Search this book" close={close}><InBookSearch bookId={book.id} autoFocus /></Drawer>}
    </ReaderSheet>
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

/** A heading above a topic, or (`head`) the topic's own. It looks the same wherever it is shown: the level decides. */
function Title({ entry, level, head = false }: { entry: TocEntry; level: number; head?: boolean }) {
  const { script, roman } = titles(entry.title);
  const Tag = head ? "h1" : "p";
  return script ? <Tag className={`l${level}`} lang={script.lang} dir="rtl">{script.text}</Tag> : <Tag className={`l${level}`} lang="ur-Latn">{roman}</Tag>;
}

function Printed({ book, page }: { book: BookDetail; page: number }) {
  return <div className="passage"><div className="block">{book.hasPdf ? <PrintedPage bookId={book.id} page={page} /> : <p className="second">The text of page {page} could not be read.</p>}</div></div>;
}

/** The end of a part: on to the rest of the topic, or to the next one. */
function Onward({ book, topic, part, parts }: { book: BookDetail; topic: number; part: number; parts: number }) {
  const at = book.topics.indexOf(topic);
  const next = book.topics[at + 1], before = book.topics[at - 1];
  return (
    <nav className="onward mono" aria-label="Topics">
      {part > 1 ? <Link to={topicPath(book.id, topic, part - 1)}>← Previous part</Link>
        : before !== undefined ? <Link to={topicPath(book.id, before)}>← Previous topic</Link> : <span />}
      {part < parts ? <Link to={topicPath(book.id, topic, part + 1)}>Continue this topic →</Link>
        : next !== undefined ? <Link to={topicPath(book.id, next)}>Next topic →</Link>
          : <p>The end of the book</p>}
    </nav>
  );
}
