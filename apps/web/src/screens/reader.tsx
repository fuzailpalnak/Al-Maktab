import type { BookDetail, Page } from "@almaktab/contracts";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { useBook } from "../api.ts";
import { Sheet } from "../components/frame.tsx";
import { Failed, isMissing, NotFound } from "../components/messages.tsx";
import { saveProgress } from "../lib/progress.ts";
import { settings } from "../lib/settings.ts";
import { plainTitle } from "../lib/text.ts";
import { ContentsList, Display, Languages, PageJump } from "../reader/controls.tsx";
import { PageText } from "../reader/page-text.tsx";
import { PrintedPage } from "../reader/printed-page.tsx";
import { usePages } from "../reader/use-pages.ts";

export function ReaderScreen({ id, page }: { id: number; page: number }) {
  const { data: book, error, retry } = useBook(id);
  if (isMissing(error)) return <NotFound what="This book" />;
  if (!book) return <Sheet name="reader" at="books">{error && <Failed what="The book" retry={retry} />}</Sheet>;
  if (page > book.pageCount) return <NotFound what="This page" />;
  return <Reader book={book} opened={page} />;
}

const STAY = 4000; // a page counts as read after this long, so passing by does not lose the reader's place

function Reader({ book, opened }: { book: BookDetail; opened: number }) {
  const [start, setStart] = useState(opened);
  const [now, setNow] = useState(opened);
  const [printed, setPrinted] = useState(false);
  const [panel, setPanel] = useState<"contents" | "display" | null>(null);
  const [target] = useState(() => Number(/^#b(\d+)$/.exec(location.hash)?.[1]) || null);
  const { pages, failed, first, last, more, before } = usePages(book.id, start, book.pageCount);
  const s = settings.use();
  const name = plainTitle(book.title, book.name);

  const { notes, linked } = useMemo(() => ({
    notes: new Map(pages.flatMap((p) => p.footnotes.map((n) => [n.id, n] as const))),
    linked: new Set(pages.flatMap((p) => p.blocks.flatMap((b) => b.footnoteRefs.map((r) => r.footnoteId)))) as Set<number>,
  }), [pages]);
  const show = useMemo(() => ({ ar: s.ar, ur: s.ur, en: s.en, harakat: s.harakat }), [s.ar, s.ur, s.en, s.harakat]);

  // --- where the reader is ---
  const list = useRef<HTMLElement>(null);
  useEffect(() => {
    const seen = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) setNow(Number((e.target as HTMLElement).dataset.page));
    }, { rootMargin: "-30% 0px -69% 0px" });
    for (const el of list.current!.querySelectorAll("[data-page]")) seen.observe(el);
    return () => seen.disconnect();
  }, [pages]);
  useEffect(() => {
    // in place, not through the router: the address follows the reader without starting the screen afresh
    const hash = now === opened ? location.hash : "";
    history.replaceState(history.state, "", `/books/${book.id}/${now}${hash}`);
    const read = setTimeout(() => saveProgress(book.id, now), STAY);
    return () => clearTimeout(read);
  }, [book.id, now, opened]);

  // --- more pages before the reader gets to them ---
  const end = useRef<HTMLDivElement>(null);
  const moreRef = useRef(more);
  moreRef.current = more;
  useEffect(() => {
    if (!pages.length || failed) return;
    const seen = new IntersectionObserver(([e]) => { if (e!.isIntersecting) moreRef.current(); }, { rootMargin: "1500px" });
    seen.observe(end.current!);
    return () => seen.disconnect();
  }, [pages, failed]);

  // --- going to a page ---
  const showPage = useCallback((page: number) => {
    list.current?.querySelector(`[data-page="${page}"]`)?.scrollIntoView();
  }, []);
  const go = useCallback((page: number) => {
    setPanel(null);
    setNow(page);
    if (page >= first && page <= last) requestAnimationFrame(() => showPage(page));
    else { setStart(page); window.scrollTo(0, 0); }
  }, [first, last, showPage]);
  const scrolled = useRef(false);
  useLayoutEffect(() => {
    if (scrolled.current || !pages.length) return;
    scrolled.current = true;
    if (target) document.getElementById(`b${target}`)?.scrollIntoView({ block: "center" });
  }, [pages, target]);

  // --- keep the line being read when the text changes size ---
  const toggle = (which: "contents" | "display") => () => setPanel(panel === which ? null : which);
  const printedView = () => {
    const page = now;
    setPrinted(!printed);
    requestAnimationFrame(() => requestAnimationFrame(() => showPage(page)));
  };
  useEffect(() => {
    if (!panel) return;
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") setPanel(null); };
    addEventListener("keydown", close);
    return () => removeEventListener("keydown", close);
  }, [panel]);

  const jump = <PageJump now={now} last={book.pageCount} go={go} />;
  const contents = <ContentsList toc={book.toc} now={now} go={go} />;
  return (
    <Sheet name="reader" at="books" title={`${name}, page ${now}`}>
      <div className="gutter desk"><div>
        <div className="stack">
          <button className="tap" aria-expanded={panel === "contents"} onClick={toggle("contents")}>Contents</button>
          {jump}
        </div>
        <Languages />
        <div className="stack">
          <button className="tap" aria-expanded={panel === "display"} onClick={toggle("display")}>Display</button>
          {panel === "display" && <Display />}
        </div>
        {book.hasPdf && <button className="switch" aria-pressed={printed} onClick={printedView}>Printed page</button>}
      </div></div>

      <div className="row name"><div className="main">
        <h1><Link className="tap" to={`/books/${book.id}`}>{name}</Link></h1>
        {first > 1 && pages.length > 0 && <div><button className="tap mute" onClick={before}>Earlier pages, from {Math.max(1, first - 6)}</button></div>}
      </div></div>

      <main ref={list} style={{ "--k": s.size, "--size": s.size } as React.CSSProperties}>
        {pages.map((p) => (
          <section key={p.page} data-page={p.page} className={`page${p.page === now ? " now" : ""}`} aria-label={`Page ${p.page}`}>
            <span className="no"><span className="desk">Page </span>{p.page}</span>
            <PageBody page={p} book={book} printed={printed}>
              <PageText page={p} notes={notes} linked={linked} show={show} target={target} />
            </PageBody>
            {p.page < book.pageCount && <Foot next={p.page + 1} go={go} />}
          </section>
        ))}
        {failed && <Failed what={pages.length ? "The next pages" : "The page"} retry={more} />}
        <div ref={end} />
      </main>

      {panel === "contents" && <nav className="panel desk" aria-label="Contents"><div data-scrolls>
        <button className="tap mute" onClick={() => setPanel(null)}>Close</button>
        {contents}
      </div></nav>}

      <div className="bar">
        {panel === "contents" && <section className="sheet-up" data-scrolls aria-label="Contents">{jump}{contents}</section>}
        {panel === "display" && <section className="sheet-up" aria-label="Display"><div className="two"><Languages /><Display /></div></section>}
        <nav aria-label="Reader">
          <button aria-expanded={panel === "contents"} onClick={toggle("contents")}>Contents</button>
          <button aria-expanded={panel === "display"} onClick={toggle("display")}>Display</button>
          {book.hasPdf && <button aria-pressed={printed} onClick={printedView}>{printed ? "Text" : "Printed page"}</button>}
        </nav>
      </div>
    </Sheet>
  );
}

function PageBody({ page, book, printed, children }: { page: Page; book: BookDetail; printed: boolean; children: React.ReactNode }) {
  if (book.hasPdf && (printed || page.textLost)) return <div className="block"><PrintedPage bookId={book.id} page={page.page} /></div>;
  if (page.textLost) return <div className="block"><p className="mute">The text of this page could not be read.</p></div>;
  if (page.blocks.length === 0 && page.footnotes.length === 0) return <div className="block"><p className="mute">This page is blank.</p></div>;
  return children;
}

/** Where one page ends: a quiet link to the next. */
function Foot({ next, go }: { next: number; go: (page: number) => void }) {
  return (
    <div className="block foot"><div>
      <a href={`${next}`} aria-label={`Read on, page ${next}`} onClick={(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); go(next); }}>
        Page {next}
      </a>
    </div></div>
  );
}
