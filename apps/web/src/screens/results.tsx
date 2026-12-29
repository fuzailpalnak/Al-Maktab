import type { SearchHit, SearchResult } from "@almaktab/contracts";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { getSearch, paths, useGet } from "../api.ts";
import { Named, Sheet } from "../components/frame.tsx";
import { Failed, Loading, Message, Spinner } from "../components/messages.tsx";
import { SearchField } from "../components/search-field.tsx";
import { topicPath } from "../lib/progress.ts";
import { count, excerpt, phraseIn, plainTitle, splitReferences } from "../lib/text.ts";

export function ResultsScreen() {
  const [params, setParams] = useSearchParams();
  const q = (params.get("q") ?? "").trim().slice(0, 300);
  const bookId = Number(params.get("book")) || null;
  const all = useGet<SearchResult>(q ? paths.search(q, null) : null); // counts every book, also while one is chosen
  const one = useGet<SearchResult>(q && bookId ? paths.search(q, bookId) : null);
  const { data, error, retry } = bookId ? one : all;
  const [choosing, setChoosing] = useState(false);
  const books = all.data?.books ?? [];
  const chosen = books.find((b) => b.id === bookId);
  const choose = (id: number | null) => {
    setChoosing(false);
    setParams(id ? { q, book: String(id) } : { q });
  };
  return (
    <Sheet name="results" at="search" title={q || "Search"}>
      <div className="row search"><div className="main"><SearchField key={q} value={q} autoFocus={!q} /></div></div>
      <main>
        {error ? <Failed what="The results" retry={retry} /> : q && !data && <Loading>Searching…</Loading>}
        {data && data.total === 0 && <Nothing q={q} />}
        {data && data.total > 0 && (
          <>
            <div className="row"><div className="main"><div className="found">
              <h1 className="mono">
                {data.totalIsMinimum ? "More than " : ""}{count(data.total, "passage")} in{" "}
                {books.length > 1
                  ? <button className="link" aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>{chosen ? plainTitle(chosen.title, chosen.name) : count(books.length, "book")}</button>
                  : books[0] && plainTitle(books[0].title, books[0].name)}
              </h1>
              {choosing && <ul>
                <li><button aria-pressed={!bookId} onClick={() => choose(null)}>All Books &amp; Notes <span>{all.data?.total}</span></button></li>
                {books.map((b) => <li key={b.id}><button aria-pressed={b.id === bookId} onClick={() => choose(b.id)}>{plainTitle(b.title, b.name)} <span>{b.hits}</span></button></li>)}
              </ul>}
            </div></div></div>
            <Hits key={`${q}|${bookId}`} q={q} bookId={bookId} first={data} />
          </>
        )}
      </main>
    </Sheet>
  );
}

const Nothing = ({ q }: { q: string }) => (
  <Message>{/\p{Script=Arabic}/u.test(q)
    ? <p>{phraseIn(q) ? "No passage has exactly these words in this order. Try All Books & Notes, which takes them in any order." : "No Arabic passage has all of these words. Try fewer words, or another form of the word."}</p>
    : <p>Search reads the Arabic text, so type in Arabic letters, for example <Link className="link" to="/search?q=الوقت" lang="ar">الوقت</Link>.</p>}
    <Link className="link" to={`/books?${new URLSearchParams({ q: phraseIn(q) ?? q })}`}>Look for it in the titles</Link>
  </Message>
);

const later = new Map<string, SearchResult[]>(); // what "More passages" brought, so going back keeps its place

function Hits({ q, bookId, first }: { q: string; bookId: number | null; first: SearchResult }) {
  const key = `${q}|${bookId}`;
  const [more, setMore] = useState(() => later.get(key) ?? []);
  const [state, setState] = useState<"ready" | "loading" | "failed">("ready");
  const cursor = (more.at(-1) ?? first).nextCursor;
  const load = async () => {
    setState("loading");
    try {
      const next = [...more, await getSearch(q, bookId, cursor!)];
      later.clear();
      later.set(key, next);
      setMore(next);
      setState("ready");
    } catch { setState("failed"); }
  };
  return (
    <>
      <ol className="lines">
        {[first, ...more].flatMap((r) => r.hits).map((h) => <li key={`${h.book.id}-${h.kind}-${h.blockIds[0]}`}><Hit hit={h} /></li>)}
      </ol>
      {cursor && <Message>
        {state === "failed" && <p>The next passages did not load.</p>}
        <button className="link" disabled={state === "loading"} aria-busy={state === "loading"} onClick={load}>{state === "loading" ? <><Spinner />Loading…</> : state === "failed" ? "Try again" : "More passages"}</button>
      </Message>}
    </>
  );
}

const LIMIT = 340;
function Hit({ hit }: { hit: SearchHit }) {
  const [whole, setWhole] = useState(false);
  const { body, references } = splitReferences(hit);
  const cut = excerpt(body, hit.highlights.filter((h) => h.end <= body.length), whole ? Infinity : LIMIT);
  const page = hit.pages[0] ?? 1;
  return (
    <article className="row line hit">
      <div className="main">
        <p lang="ar" dir="rtl">{cut.cutBefore && "… "}{cut.pieces.map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : p.text))}{cut.cutAfter && " …"}</p>
        {(cut.cutBefore || cut.cutAfter) && <div dir="rtl"><button className="link more" lang="en" onClick={() => setWhole(true)}>Whole passage</button></div>}
      </div>
      <div className="margin">
        <Link to={`${topicPath(hit.book.id, hit.section?.id ?? 0)}#b${hit.blockIds[0]}`} state={{ search: true }}>
          <Named title={hit.book.title} name={hit.book.name} />
          <span className="mono">Page {page}{hit.kind === "footnote" && `, footnote${hit.label ? ` ${hit.label}` : ""}`}</span>
        </Link>
        {references.slice(0, 3).map((r) => <span key={r} lang="ar" dir="rtl">{r}</span>)}
      </div>
    </article>
  );
}
