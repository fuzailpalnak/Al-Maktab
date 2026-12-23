import { useState } from "react";
import { useNavigate } from "react-router";

export function SearchField({ value = "", autoFocus = false }: { value?: string; autoFocus?: boolean }) {
  const [text, setText] = useState(value);
  const navigate = useNavigate();
  return (
    <form className="field" role="search" action="/search" onSubmit={(e) => {
      e.preventDefault();
      if (text.trim()) navigate(`/search?${new URLSearchParams({ q: text.trim() })}`);
    }}>
      <button>Search</button>
      <input name="q" type="search" dir="rtl" lang="ar" value={text} onChange={(e) => setText(e.target.value)} maxLength={300}
        autoFocus={autoFocus} autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="search"
        aria-label="Search the Arabic text of every book" placeholder="ابحث في نصوص الكتب" />
    </form>
  );
}
