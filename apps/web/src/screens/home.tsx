import { Link } from "react-router";
import { useBooks } from "../api.ts";
import { Sheet, Wordmark } from "../components/frame.tsx";
import { SearchField } from "../components/search-field.tsx";
import { placeIn, placePath, progress } from "../lib/progress.ts";
import { count, titles } from "../lib/text.ts";

const canType = matchMedia("(hover: hover)").matches; // on a phone, focus would open the keyboard

export function HomeScreen() {
  const { data: books } = useBooks();
  const read = progress.use();
  const book = books?.find((b) => b.id === read.last);
  const place = book && placeIn(read, book.id);
  const title = book && titles(book.title, book.name);
  return (
    <Sheet name="home" at="search" mark={false}>
      <main>
        <h1 className="hidden">Al-Maktab</h1>
        <div className="row title">
          <div className="main"><Wordmark /></div>
          <p className="margin desk" aria-hidden="true">Al-Maktab</p>
        </div>
        <div className="row search">
          <div className="main"><SearchField autoFocus={canType} /></div>
          <p className="margin">{books ? `Arabic text of all ${count(books.length, "book")}` : "\u00A0"}</p>
        </div>
        {place && (
          <div className="row resume">
            <div className="main">
              <Link to={placePath(book.id, place)}>
                {title?.script ? <span lang={title.script.lang} dir="rtl">{title.script.text}</span> : <span>{title?.roman}</span>}
                <span>Continue reading</span>
              </Link>
            </div>
            <p className="number red"><span className="desk">Page </span>{place.page}</p>
          </div>
        )}
      </main>
    </Sheet>
  );
}
