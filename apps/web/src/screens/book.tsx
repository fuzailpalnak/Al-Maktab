import type { TocEntry } from "@almaktab/contracts";
import { ExternalLink, FileText } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { paths, useBook } from "../api.ts";
import { Sheet } from "../components/frame.tsx";
import { Failed, isMissing, NotFound } from "../components/messages.tsx";
import { InBookSearch } from "../components/search-field.tsx";
import { placeIn, placePath, progress, topicPath } from "../lib/progress.ts";
import { chapters, count, plainTitle, sectionAt, titleMatches, titles } from "../lib/text.ts";

/** These pages are set large and hold some 90 words with their translations: about a minute each. */
const readingTime = (pages: number) => (pages < 60 ? `About ${Math.max(5, Math.round(pages / 5) * 5)} minutes` : `About ${count(Math.round(pages / 60), "hour")}`);

export function BookScreen({ id }: { id: number }) {
  const { data: book, error, retry } = useBook(id);
  const place = placeIn(progress.use(), id);
  const [typed, setTyped] = useState("");
  if (isMissing(error)) return <NotFound what="This book" />;
  const back = <div className="row back"><div className="main"><Link className="mono" to="/books">← All books</Link></div></div>;
  if (!book) return <Sheet name="book" at="books">{back}{error && <Failed what="The book" retry={retry} />}</Sheet>;
  const { script, roman } = titles(book.title, book.name);
  const here = place?.topic ?? (place ? sectionAt(book.toc, place.page)?.id : undefined);
  const first = topicPath(id, book.topics[0] ?? 0);
  return (
    <Sheet name="book" at="books" title={plainTitle(book.title, book.name)}>
      {back}
      <main>
        <div className="row title">
          <div className="main">
            {script ? <h1 lang={script.lang} dir="rtl">{script.text}</h1> : <h1 lang="ur-Latn">{roman}</h1>}
            {script && roman && <p className="roman" lang="ur-Latn">{roman}</p>}
            <div className="go">
              {place && <Link className="link" to={first}>Start from page 1</Link>}
              <Link className="solid" to={place ? placePath(id, place) : first}>{place ? `Continue — page ${place.page} →` : "Start reading →"}</Link>
            </div>
          </div>
          <dl className="margin facts">
            {book.author && <div><dt>Author</dt><dd>{book.author}</dd></div>}
            <div><dt>Length</dt><dd>{count(book.pageCount, "page")}</dd></div>
            <div><dt>Reading time</dt><dd>{readingTime(book.pageCount)}</dd></div>
            <div><dt>Languages</dt><dd>Arabic, Urdu{book.toc.some((e) => e.title.roman) && ", Roman Urdu"}</dd></div>
            {book.hasPdf && <div><dt>Original</dt><dd><a className="link" href={paths.file(id)} target="_blank" rel="noreferrer">
              <FileText size={16} strokeWidth={1.5} aria-hidden="true" />Printed book (PDF)<ExternalLink size={16} strokeWidth={1.5} aria-hidden="true" /></a></dd></div>}
          </dl>
        </div>
        <div className="row inside"><div className="main"><InBookSearch bookId={id} typing={setTyped} slash /></div></div>
        {book.toc.length > 0 && (typed.trim() ? <Matching bookId={id} toc={book.toc} typed={typed} here={here} /> : <Contents bookId={id} toc={book.toc} here={here} />)}
      </main>
    </Sheet>
  );
}

function Line({ entry, depth = 0, aside }: { entry: TocEntry; depth?: number; aside?: string }) {
  const { script, roman } = titles(entry.title);
  return (
    <>
      <span className="main">
        {aside && <span className="mono aside">{aside}</span>}
        <span className="both" style={{ paddingRight: depth * 24 }}>
          {script && <span className="name" lang={script.lang} dir="rtl">{script.text}</span>}
          {roman && <span className={script ? "roman" : "name"} lang="ur-Latn">{roman}</span>}
        </span>
      </span>
      <span className="margin mono">{entry.page}</span>
    </>
  );
}
const Entry = ({ bookId, entry, depth, here }: { bookId: number; entry: TocEntry; depth?: number; here?: number }) => (
  <Link className={`row line${entry.id === here ? " here" : ""}`} aria-current={entry.id === here || undefined} to={topicPath(bookId, entry.id)}><Line entry={entry} depth={depth} /></Link>
);

/** The topics whose titles have the words typed into the search. */
function Matching({ bookId, toc, typed, here }: { bookId: number; toc: TocEntry[]; typed: string; here?: number }) {
  const found = toc.filter((e) => titleMatches(e.title, "", typed));
  return (
    <section className="toc" aria-label="Matching topics">
      <div className="row"><p className="main mono count" role="status">{found.length ? `${count(found.length, "topic title")} with these words` : "No topic title has these words"}</p></div>
      <ul className="lines">{found.map((e) => <li key={e.id}><Entry bookId={bookId} entry={e} here={here} /></li>)}</ul>
    </section>
  );
}

function Contents({ bookId, toc, here }: { bookId: number; toc: TocEntry[]; here?: number }) {
  const all = chapters(toc);
  const [open, setOpen] = useState(() => all.find((c) => c.sections.some((s) => s.entry.id === here))?.entry.id);
  return (
    <section className="toc" aria-label="Contents">
      <ul className="lines">{all.map(({ entry, sections }) => (
        <li key={entry.id}>
          {sections.length === 0 ? <Entry bookId={bookId} entry={entry} here={here} /> : (
            <button className={`row line${entry.id === here && open !== entry.id ? " here" : ""}`} aria-expanded={open === entry.id}
              onClick={() => setOpen(open === entry.id ? undefined : entry.id)}><Line entry={entry} aside={`${open === entry.id ? "−" : "+"} ${count(sections.length, "section")}`} /></button>
          )}
          {open === entry.id && sections.length > 0 && <ul className="sections">{sections.map((s) => <li key={s.entry.id}><Entry bookId={bookId} entry={s.entry} depth={s.depth} here={here} /></li>)}</ul>}
        </li>
      ))}</ul>
    </section>
  );
}
