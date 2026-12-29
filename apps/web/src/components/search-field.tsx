import { ArrowLeft, Search } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";
import { useNavigate } from "react-router";
import { asPhrase, phraseIn } from "../lib/text.ts";

/** "/" goes to the field, wherever on the screen one is. */
export function useSlash(field: RefObject<HTMLInputElement | null>) {
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || (e.target as Element).closest?.("input, textarea, dialog")) return;
      e.preventDefault();
      field.current?.focus();
    };
    addEventListener("keydown", press);
    return () => removeEventListener("keydown", press);
  }, [field]);
}

const SCOPES = [["all", "All Books & Notes"], ["phrase", "Exact phrase"], ["titles", "Titles only"]] as const;
type Scope = (typeof SCOPES)[number][0];

/** Search in all books. The scopes: every word in any order; these words in this order; the names of the books. */
export function SearchField({ value = "", autoFocus = false }: { value?: string; autoFocus?: boolean }) {
  const phrase = phraseIn(value);
  const [text, setText] = useState(phrase ?? value);
  const [scope, setScope] = useState<Scope>(phrase ? "phrase" : "all");
  const navigate = useNavigate();
  const field = useRef<HTMLInputElement>(null);
  useSlash(field);
  useEffect(() => { if (autoFocus) field.current!.focus(); }, [autoFocus]);
  const go = (scope: Scope) => {
    const words = text.trim();
    if (!words) return;
    navigate(`${scope === "titles" ? "/books" : "/search"}?${new URLSearchParams({ q: scope === "phrase" ? asPhrase(words) : words })}`);
  };
  return (
    <form role="search" action="/search" onSubmit={(e) => { e.preventDefault(); go(scope); }}>
      <div className="field large">
        {text.trim() ? <button className="submit" aria-label="Search"><ArrowLeft size={18} strokeWidth={1.5} /></button> : <kbd className="mono wide">/</kbd>}
        <input ref={field} name="q" type="search" dir={text ? "auto" : "rtl"} lang="ar" value={text} onChange={(e) => setText(e.target.value)} maxLength={290}
          autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="search"
          aria-label={scope === "titles" ? "Search the titles of the books" : "Search the Arabic text of every book"}
          placeholder={scope === "titles" ? "ابحث في عناوين الكتب" : "ابحث في نصوص الكتب العربية"} />
        <Search size={18} strokeWidth={1.5} aria-hidden="true" />
      </div>
      <div className="scopes" role="group" aria-label="Where to search">{SCOPES.map(([key, name]) =>
        <button type="button" key={key} aria-pressed={scope === key} onClick={() => { setScope(key); field.current!.focus(); if (value) go(key); }}>{name}</button>)}</div>
    </form>
  );
}

/** Search in one book. `typing` lets a screen narrow its contents at the same time. */
export function InBookSearch({ bookId, typing, autoFocus = false, slash = false }: {
  bookId: number; typing?: (text: string) => void; autoFocus?: boolean; slash?: boolean;
}) {
  const [text, setText] = useState("");
  const navigate = useNavigate();
  const field = useRef<HTMLInputElement>(null), none = useRef<HTMLInputElement>(null);
  useSlash(slash ? field : none);
  useEffect(() => { if (autoFocus) field.current!.focus(); }, [autoFocus]);
  return (
    <form className="field" role="search" onSubmit={(e) => {
      e.preventDefault();
      if (text.trim()) navigate(`/search?${new URLSearchParams({ q: text.trim(), book: String(bookId) })}`);
    }}>
      <Search size={16} strokeWidth={1.5} aria-hidden="true" />
      <input ref={field} type="search" dir="auto" value={text} maxLength={300} autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="search"
        onChange={(e) => { setText(e.target.value); typing?.(e.target.value); }}
        aria-label="Search within this book" placeholder="Search within this book…" />
      {text.trim() && <button className="mono">Search the Arabic text →</button>}
    </form>
  );
}
