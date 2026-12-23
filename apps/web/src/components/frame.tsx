import { useEffect, type ReactNode } from "react";
import { Link } from "react-router";

/** المكتب without its alif, which is the line itself (styles.css, .word and .sheet). */
const REST = "لمكتب";

export const Wordmark = () => <div className="word"><span lang="ar" dir="rtl" aria-hidden="true">{REST}</span></div>;

export function useTitle(title?: string) {
  useEffect(() => { document.title = title ? `${title} · Al-Maktab` : "Al-Maktab"; }, [title]);
}

export function Sheet({ name, at, mark = true, title, children }: {
  name: string; at?: "search" | "books"; mark?: boolean; title?: string; children: ReactNode;
}) {
  useTitle(title);
  return (
    <div className={`sheet ${name}`}>
      <header className="row top">
        <div className="main">
          <nav aria-label="Main">
            <Link className="tap" to="/" aria-current={at === "search" ? "page" : undefined}>Search</Link>
            <Link className="tap" to="/books" aria-current={at === "books" ? "page" : undefined}>Books</Link>
          </nav>
          {mark && <Link className="mark" to="/" aria-label="Al-Maktab, home" lang="ar" dir="rtl">{REST}</Link>}
        </div>
      </header>
      {children}
    </div>
  );
}
