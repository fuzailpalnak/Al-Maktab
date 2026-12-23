import { Link } from "react-router";
import { useBooks } from "../api.ts";
import { Sheet } from "../components/frame.tsx";
import { Failed } from "../components/messages.tsx";
import { placeIn, progress } from "../lib/progress.ts";
import { count, titles } from "../lib/text.ts";

export function BooksScreen() {
  const { data, error, retry } = useBooks();
  const read = progress.use(), last = read.last;
  // the book being read comes first
  const books = data && [...data].sort((a, b) => Number(b.id === last) - Number(a.id === last));
  const authors = new Set(data?.map((b) => b.author));
  const author = authors.size === 1 ? [...authors][0] : null;
  return (
    <Sheet name="books" at="books" title="Books">
      <main>
        <div className="row title">
          <div className="main"><h1>{books ? count(books.length, "book") : "Books"}{author && <> by <span className="phone"><br /></span>{author}</>}</h1></div>
          {books && <span className="number phone">pages</span>}
        </div>
        {error && <Failed what="The books" retry={retry} />}
        <ul>{books?.map((b) => {
          const { script, roman } = titles(b.title, b.name);
          const page = b.id === last ? placeIn(read, b.id)?.page : undefined;
          return (
            <li key={b.id}>
              <Link className={`row entry${page ? " here" : ""}`} to={`/books/${b.id}`}>
                <span className="main"><span>
                  {roman && <span lang="ur-Latn">{roman}</span>}
                  {script && <span lang={script.lang} dir="rtl">{script.text}</span>}
                </span></span>
                <span className="number">
                  <span className="desk">{page ? `Page ${page} of ${b.pageCount}` : count(b.pageCount, "page")}</span>
                  <span className="phone">{page ?? b.pageCount}</span>
                </span>
              </Link>
            </li>
          );
        })}</ul>
      </main>
    </Sheet>
  );
}
