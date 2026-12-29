import type { Book } from "@almaktab/contracts";
import { useRef } from "react";
import { Link, useSearchParams } from "react-router";
import { useBooks } from "../api.ts";
import { Sheet } from "../components/frame.tsx";
import { Failed, Loading, Message } from "../components/messages.tsx";
import { useSlash } from "../components/search-field.tsx";
import { placeIn, placePath, progress } from "../lib/progress.ts";
import { count, plainTitle, titleMatches, titles } from "../lib/text.ts";

const SORTS = [["recent", "Recent"], ["title", "Title"], ["length", "Length"]] as const;

export function BooksScreen() {
  const { data, error, retry } = useBooks();
  const read = progress.use();
  const [params, setParams] = useSearchParams();
  const typed = params.get("q") ?? "";
  const sort = SORTS.find(([key]) => key === params.get("sort"))?.[0] ?? "recent";
  const field = useRef<HTMLInputElement>(null);
  useSlash(field);
  const set = (key: string, value: string) => setParams((now) => {
    if (value) now.set(key, value); else now.delete(key);
    return now;
  }, { replace: true });

  // read last comes first; places kept without a time come after those with one
  const when = (b: Book) => (b.id === read.last ? Infinity : placeIn(read, b.id) ? placeIn(read, b.id)!.at ?? 1 : 0);
  const orders = {
    recent: (a: Book, b: Book) => (when(a) === when(b) ? a.id - b.id : when(b) - when(a)),
    title: (a: Book, b: Book) => plainTitle(a.title, a.name).localeCompare(plainTitle(b.title, b.name)),
    length: (a: Book, b: Book) => b.pageCount - a.pageCount,
  };
  const books = data?.filter((b) => titleMatches(b.title, b.name, typed)).sort(orders[sort]);
  const authors = new Set(data?.map((b) => b.author));
  const author = authors.size === 1 ? [...authors][0] : null;
  return (
    <Sheet name="books" at="books" title="Books & Notes">
      <main>
        <div className="row title">
          <h1 className="main display">Books &amp; Notes</h1>
          <p className="margin second">{author && `by ${author}`}</p>
        </div>
        <div className="row"><div className="main tools">
          <div className="field">
            <input ref={field} type="search" dir="auto" value={typed} onChange={(e) => set("q", e.target.value)} autoComplete="off" spellCheck={false}
              aria-label="Filter by title" placeholder="Filter by title…" />
          </div>
          <div className="scopes" role="group" aria-label="Order">{SORTS.map(([key, name]) =>
            <button key={key} aria-pressed={sort === key} onClick={() => set("sort", key === "recent" ? "" : key)}>{name}</button>)}</div>
        </div></div>
        {error ? <Failed what="The books" retry={retry} /> : !data && <Loading>Loading the books…</Loading>}
        {data && books?.length === 0 && <Message><p>No title has these words.</p><button className="link" onClick={() => set("q", "")}>Show all books &amp; notes</button></Message>}
        <ul className="lines">{books?.map((b) => {
          const { script, roman } = titles(b.title, b.name);
          const place = placeIn(read, b.id);
          return (
            <li key={b.id} className={`row line${place ? " here" : ""}`}>
              <Link className="main cover" to={`/books/${b.id}`}>
                {script && <span className="name" lang={script.lang} dir="rtl">{script.text}</span>}
                {roman && <span className={script ? "roman" : "name"} lang="ur-Latn">{roman}</span>}
              </Link>
              <span className="margin mono">
                <span>{place ? `Page ${place.page} of ${b.pageCount}` : count(b.pageCount, "page")}</span>
                {place && <Link className="cue" to={placePath(b.id, place)} aria-label={`Resume ${plainTitle(b.title, b.name)}`}>Resume →</Link>}
              </span>
            </li>
          );
        })}</ul>
      </main>
    </Sheet>
  );
}
