import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import type { Title } from "@almaktab/contracts";
import { useBooks } from "../api.ts";
import { count, titles } from "../lib/text.ts";

/** The name of the website. It also stands in index.html and public/manifest.webmanifest. */
const SITE = "مكتبة أبي زيد";
export const Wordmark = () => <span className="word" lang="ar" dir="rtl">{SITE}</span>;

export function useTitle(title?: string) {
  useEffect(() => { document.title = title ? `${title} · ${SITE}` : SITE; }, [title]);
}

/** A title in one line, in Roman letters if the book gives them, set in the face of its script. */
export function Named({ title, name = "" }: { title: Title; name?: string }) {
  const { script, roman } = titles(title, name);
  return roman ? <span lang="ur-Latn">{roman}</span> : <span lang={script?.lang} dir="rtl">{script?.text}</span>;
}

/** Every screen but the reader: the masthead, and under it the spine with text left and particulars right. */
export function Sheet({ name, at, title, children }: { name: string; at?: "search" | "books"; title?: string; children: ReactNode }) {
  useTitle(title);
  const { data: books } = useBooks();
  return (
    <div className={`sheet ${name}`}>
      <header className="masthead row">
        <nav aria-label="Main">
          <Link to="/" aria-current={at === "search" ? "page" : undefined}>Search</Link>
          <Link to="/books" aria-current={at === "books" ? "page" : undefined}>Books &amp; Notes</Link>
        </nav>
        <div className="corpus">
          <Link to="/" aria-label={`${SITE}, home`}><Wordmark /></Link>
          {books && <span className="mono wide">{count(books.length, "volume")}</span>}
        </div>
      </header>
      <div className="body">{children}</div>
    </div>
  );
}

/** The reader: a strip that says where one is and steps aside while reading. */
export function ReaderSheet({ title, where, children }: { title?: string; where?: ReactNode; children: ReactNode }) {
  useTitle(title);
  const [away, setAway] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let last = window.scrollY;
    const move = () => {
      if (!bar.current) return; // the reader was just left
      const y = window.scrollY, whole = document.documentElement.scrollHeight - innerHeight;
      bar.current.style.transform = `scaleX(${whole > 0 ? Math.min(1, Math.max(0, y / whole)) : 1})`;
      if (Math.abs(y - last) < 6 && y > 80) return; // a trembling finger is not a change of direction
      setAway(y > last && y > 80);
      last = y;
    };
    move();
    const resized = new ResizeObserver(move); // the text came in, or changed its size
    resized.observe(document.body);
    addEventListener("scroll", move, { passive: true });
    return () => { resized.disconnect(); removeEventListener("scroll", move); };
  }, []);
  return (
    <div className="sheet reader">
      <header className={`strip${away ? " away" : ""}`}>
        <nav aria-label="Where you are"><Link className="mono" to="/books">← Books &amp; Notes</Link>{where}</nav>
        {title && <div className="read" ref={bar} aria-hidden="true" />}{/* nothing is read while the text is on its way */}
      </header>
      <div className="body">{children}</div>
    </div>
  );
}
