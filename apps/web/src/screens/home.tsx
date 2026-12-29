import { Link } from "react-router";
import { useBook, useBooks } from "../api.ts";
import { Named, Sheet, Wordmark } from "../components/frame.tsx";
import { Spinner } from "../components/messages.tsx";
import { SearchField } from "../components/search-field.tsx";
import { placeIn, placePath, progress, type Place } from "../lib/progress.ts";
import { count, sectionAt, titles } from "../lib/text.ts";
import type { Book } from "@almaktab/contracts";

const canType = matchMedia("(hover: hover)").matches; // on a phone, focus would open the keyboard

export function HomeScreen() {
  const { data: books, error, retry } = useBooks();
  const read = progress.use();
  const book = books?.find((b) => b.id === read.last);
  const place = book && placeIn(read, book.id);
  return (
    <Sheet name="home" at="search">
      <main>
        <div className="row hero">
          <h1 className="main"><Wordmark /></h1>
          <div className="margin">
            <div className="second" role="status">
              {books ? `${count(books.length, "book")} and lecture notes`
                : error ? <>The books did not load. <button className="link" onClick={retry}>Try again</button></>
                : <span className="loading"><Spinner />Loading the books…</span>}
            </div>
          </div>
        </div>
        <div className="row"><div className="main"><SearchField autoFocus={canType} /></div></div>
        {book && place && <Resume book={book} place={place} />}
      </main>
    </Sheet>
  );
}

function Resume({ book, place }: { book: Book; place: Place }) {
  const { data, error } = useBook(book.id); // for the topic's name
  const topic = data && (data.toc.find((e) => e.id === place.topic) ?? sectionAt(data.toc, place.page));
  const { script, roman } = titles(book.title, book.name);
  const part = Math.round((place.page / book.pageCount) * 100);
  return (
    <Link className="row line resume here" to={placePath(book.id, place)}>
      <span className="main">
        {script ? <span className="name" lang={script.lang} dir="rtl">{script.text}</span> : <span className="name" lang="ur-Latn">{roman}</span>}
        <span className="topic-name">{topic ? <Named title={{ ...topic.title, roman: topic.title.ur || topic.title.ar ? null : topic.title.roman }} /> : data || error ? "\u00A0" : <span className="loading"><Spinner />Loading…</span>}</span>
        <span className="track" aria-hidden="true"><span style={{ width: `${part}%` }} /></span>
        <span className="mono cue">Continue reading →</span>
      </span>
      <span className="margin mono">Page {place.page} of {book.pageCount} · {part}%</span>
    </Link>
  );
}
