import type { TocEntry } from "@almaktab/contracts";
import { useState } from "react";
import { Link } from "react-router";
import { paths, useBook } from "../api.ts";
import { Sheet } from "../components/frame.tsx";
import { Failed, isMissing, NotFound } from "../components/messages.tsx";
import { placeIn, placePath, progress, topicPath } from "../lib/progress.ts";
import { chapters, count, plainTitle, sectionAt, titles } from "../lib/text.ts";

export function BookScreen({ id }: { id: number }) {
  const { data: book, error, retry } = useBook(id);
  const place = placeIn(progress.use(), id);
  const page = place?.page;
  if (isMissing(error)) return <NotFound what="This book" />;
  if (!book) return <Sheet name="book" at="books">{error && <Failed what="The book" retry={retry} />}</Sheet>;
  const { script, roman } = titles(book.title, book.name);
  const here = place?.topic ?? (page ? sectionAt(book.toc, page)?.id : undefined);
  return (
    <Sheet name="book" at="books" title={plainTitle(book.title, book.name)}>
      <main>
        <div className="row title">
          <div className="main">
            {script ? <h1 lang={script.lang} dir="rtl">{script.text}</h1> : <h1 lang="ur-Latn">{roman}</h1>}
            {script && roman && <p lang="ur-Latn">{roman}</p>}
          </div>
          <div className="margin">
            {book.author && <p>{book.author}</p>}
            <p>{count(book.pageCount, "page")}</p>
            {book.hasPdf && <a className="tap under" href={paths.file(id)} target="_blank" rel="noreferrer">Printed book (PDF)</a>}
          </div>
        </div>
        <div className="row go">
          <div className="main"><Link className="solid" to={place ? placePath(id, place) : topicPath(id, book.topics[0] ?? 0)}>{page ? "Continue reading" : "Start reading"}</Link></div>
          {page && <span className="number red"><span className="desk">Page </span>{page}</span>}
        </div>
        {book.toc.length > 0 && <Contents bookId={id} toc={book.toc} here={here} />}
      </main>
    </Sheet>
  );
}

function Contents({ bookId, toc, here }: { bookId: number; toc: TocEntry[]; here?: number }) {
  const all = chapters(toc);
  const [open, setOpen] = useState(() => all.find((c) => c.sections.some((s) => s.entry.id === here))?.entry.id);
  const line = (e: TocEntry, depth = 0, aside?: string) => {
    const { script, roman } = titles(e.title);
    return (
      <>
        <span className="main"><span>
          {aside ? <span className="mute">{aside}</span> : roman && <span lang="ur-Latn">{roman}</span>}
          {script && <span lang={script.lang} dir="rtl" style={{ paddingRight: depth * 24 }}>{script.text}</span>}
        </span></span>
        <span className="number">{e.page}</span>
      </>
    );
  };
  const link = (e: TocEntry, depth = 0) => (
    <Link className={`row entry${e.id === here ? " here" : ""}`} aria-current={e.id === here || undefined} to={topicPath(bookId, e.id)}>{line(e, depth)}</Link>
  );
  return (
    <section className="toc" aria-label="Contents">
      <ul>{all.map(({ entry, sections }) => (
        <li key={entry.id}>
          {sections.length === 0 ? link(entry) : (
            <button className={`row entry${entry.id === here && open !== entry.id ? " here" : ""}`} aria-expanded={open === entry.id}
              onClick={() => setOpen(open === entry.id ? undefined : entry.id)}>{line(entry, 0, count(sections.length, "section"))}</button>
          )}
          {open === entry.id && sections.length > 0 && <ul className="sections">{sections.map((s) => <li key={s.entry.id}>{link(s.entry, s.depth)}</li>)}</ul>}
        </li>
      ))}</ul>
    </section>
  );
}
