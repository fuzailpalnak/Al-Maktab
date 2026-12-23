import type { TocEntry } from "@almaktab/contracts";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Shown } from "../lib/passages.ts";
import { isDark, settings, TRANSLATIONS } from "../lib/settings.ts";
import { titles } from "../lib/text.ts";

export const Switch = ({ on, off = false, onClick, lang, children }: { on: boolean; off?: boolean; onClick: () => void; lang?: string; children: string }) =>
  <button className="switch" lang={lang} aria-pressed={on} disabled={off} onClick={onClick}>{children}</button>;

/** What stands under the Arabic. One the topic does not have cannot be chosen. */
export function Translations(there: Shown) {
  const s = settings.use();
  return <div className="stack" role="group" aria-label="Translation">{TRANSLATIONS.map(([key, name, lang]) =>
    <Switch key={key} lang={lang} on={s[key]} off={!there[key]} onClick={() => settings.set({ [key]: !s[key] })}>{name}</Switch>)}</div>;
}

export function Display({ children }: { children?: ReactNode }) {
  const s = settings.use();
  const dark = isDark(s.theme);
  const size = (by: number) => settings.set({ size: Math.round(Math.min(1.6, Math.max(0.7, s.size + by)) * 10) / 10 });
  return (
    <div className="stack">
      <Switch on={s.harakat} onClick={() => settings.set({ harakat: !s.harakat })}>Harakat</Switch>
      <Switch on={dark} onClick={() => settings.set({ theme: dark ? "light" : "dark" })}>Night</Switch>
      {children}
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
      <label className="jump">Printed page <input inputMode="numeric" autoComplete="off" maxLength={5} value={typed ?? now}
        onFocus={(e) => e.target.select()} onChange={(e) => setTyped(e.target.value.replace(/\D/g, ""))} onBlur={() => setTyped(null)} /></label>
      of {last}
    </form>
  );
}

export function ContentsList({ toc, here, go }: { toc: TocEntry[]; here: number; go: (section: number) => void }) {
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
        <li key={e.id}><button ref={e.id === here ? current : undefined} aria-current={e.id === here || undefined} onClick={() => go(e.id)}>
          <span>{e.page}</span>
          {script ? <span lang={script.lang} dir="rtl" style={{ paddingRight: e.parentId ? 18 : 0 }}>{script.text}</span> : <span lang="ur-Latn">{roman}</span>}
        </button></li>
      );
    })}</ul>
  );
}
