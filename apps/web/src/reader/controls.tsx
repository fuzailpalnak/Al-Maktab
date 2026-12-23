import type { TocEntry } from "@almaktab/contracts";
import { useEffect, useRef, useState } from "react";
import { isDark, LANGUAGES, settings, toggleLanguage } from "../lib/settings.ts";
import { sectionAt, titles } from "../lib/text.ts";

const Switch = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: string }) =>
  <button className="switch" aria-pressed={on} onClick={onClick}>{children}</button>;

export function Languages() {
  const s = settings.use();
  return <div className="stack" role="group" aria-label="Languages">{LANGUAGES.map(([key, name]) => <Switch key={key} on={s[key]} onClick={() => toggleLanguage(key)}>{name}</Switch>)}</div>;
}

export function Display() {
  const s = settings.use();
  const dark = isDark(s.theme);
  const size = (by: number) => settings.set({ size: Math.round(Math.min(1.6, Math.max(0.7, s.size + by)) * 10) / 10 });
  return (
    <div className="stack">
      <Switch on={s.harakat} onClick={() => settings.set({ harakat: !s.harakat })}>Harakat</Switch>
      <Switch on={dark} onClick={() => settings.set({ theme: dark ? "light" : "dark" })}>Night</Switch>
      <div className="sizes">
        <button aria-label="Smaller text" onClick={() => size(-0.1)}>A</button>
        <button aria-label="Larger text" onClick={() => size(0.1)}>A</button>
      </div>
    </div>
  );
}

export function PageJump({ now, last, go }: { now: number; last: number; go: (page: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  const submit = () => {
    const page = Number(typed);
    if (typed && Number.isInteger(page) && page >= 1) go(Math.min(page, last));
    setTyped(null);
  };
  return (
    <form className="jump" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <label className="jump">Page <input inputMode="numeric" autoComplete="off" maxLength={5} value={typed ?? now}
        onFocus={(e) => e.target.select()} onChange={(e) => setTyped(e.target.value.replace(/\D/g, ""))} onBlur={() => setTyped(null)} /></label>
      of {last}
    </form>
  );
}

export function ContentsList({ toc, now, go }: { toc: TocEntry[]; now: number; go: (page: number) => void }) {
  const here = sectionAt(toc, now)?.id;
  const current = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // only the list scrolls, never the book
    const item = current.current, list = item?.closest<HTMLElement>("[data-scrolls]");
    if (item && list) list.scrollTop = item.getBoundingClientRect().top - list.getBoundingClientRect().top - list.clientHeight / 3;
  }, []);
  if (toc.length === 0) return <p className="mute">This book has no contents.</p>;
  return (
    <ul className="lines">{toc.map((e) => {
      const { script, roman } = titles(e.title);
      return (
        <li key={e.id}><button ref={e.id === here ? current : undefined} aria-current={e.id === here || undefined} onClick={() => go(e.page)}>
          <span>{e.page}</span>
          {script ? <span lang={script.lang} dir="rtl" style={{ paddingRight: e.parentId ? 18 : 0 }}>{script.text}</span> : <span lang="ur-Latn">{roman}</span>}
        </button></li>
      );
    })}</ul>
  );
}
