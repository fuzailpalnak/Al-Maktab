import type { TocEntry } from "@almaktab/contracts";
import { X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Shown } from "../lib/passages.ts";
import { settings, THEMES, themeOf, TRANSLATIONS } from "../lib/settings.ts";
import { titles } from "../lib/text.ts";

export const Toggle = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: string }) =>
  <button className="toggle" role="switch" aria-checked={on} onClick={onClick}><span>{children}</span><span className="mono" aria-hidden="true">{on ? "On" : "Off"}</span></button>;

/** What stands under the Arabic: either, both or neither. One the topic does not have cannot be chosen. */
export function Translations(there: Shown) {
  const s = settings.use();
  return <div className="segments" role="group" aria-label="Translation">{TRANSLATIONS.map(([key, name, lang]) =>
    <button key={key} lang={lang === "ur" ? lang : undefined} aria-pressed={s[key]} disabled={!there[key]} title={there[key] ? undefined : "Not printed for this topic"}
      onClick={() => settings.set({ [key]: !s[key] })}>{name}</button>)}</div>;
}

export function Display({ children }: { children?: ReactNode }) {
  const s = settings.use();
  const theme = themeOf(s.theme);
  const size = (by: number) => settings.set({ size: Math.round(Math.min(1.6, Math.max(0.7, s.size + by)) * 10) / 10 });
  return (
    <>
      <div className="segments" role="group" aria-label="Theme">{THEMES.map(([key, name]) =>
        <button key={key} aria-pressed={theme === key} onClick={() => settings.set({ theme: key })}>{name}</button>)}</div>
      <div className="setting"><span>Text size</span><div className="segments">
        <button aria-label="Smaller text" disabled={s.size <= 0.7} onClick={() => size(-0.1)}>A-</button>
        <button aria-label="Larger text" disabled={s.size >= 1.6} onClick={() => size(0.1)}>A+</button>
      </div></div>
      <div className="setting"><span>Line spacing</span><div className="segments" role="group" aria-label="Line spacing">{["Close", "Normal", "Open"].map((name, i) =>
        <button key={name} aria-pressed={s.leading === i} onClick={() => settings.set({ leading: i })}>{name}</button>)}</div></div>
      <Toggle on={s.harakat} onClick={() => settings.set({ harakat: !s.harakat })}>Harakat</Toggle>
      {children}
    </>
  );
}

/** Slides over the page from the side of the rail. The browser's own dialog keeps the focus inside and closes on Escape. */
export function Drawer({ name, label, close, children }: { name: string; label: string; close: () => void; children: ReactNode }) {
  const box = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => { if (!box.current!.open) box.current!.showModal(); }, []);
  return (
    <dialog className={name} ref={box} aria-label={label} onClose={close} onClick={(e) => { if (e.target === box.current) close(); }}>
      <div data-scrolls>
        <header><h2 className="mono">{label}</h2><button className="icon" aria-label="Close" onClick={close}><X size={18} strokeWidth={1.5} /></button></header>
        {children}
      </div>
    </dialog>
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
    <form className="jump mono" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <label>Printed page <input inputMode="numeric" autoComplete="off" maxLength={5} value={typed ?? now}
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
  if (toc.length === 0) return <p className="second">This book has no contents.</p>;
  return (
    <ul className="contents">{toc.map((e) => {
      const { script, roman } = titles(e.title);
      return (
        <li key={e.id}><button ref={e.id === here ? current : undefined} aria-current={e.id === here || undefined} onClick={() => go(e.id)}>
          <span className="mono">{e.page}</span>
          {script ? <span lang={script.lang} dir="rtl" style={{ paddingRight: e.parentId ? 18 : 0 }}>{script.text}</span> : <span lang="ur-Latn">{roman}</span>}
        </button></li>
      );
    })}</ul>
  );
}
