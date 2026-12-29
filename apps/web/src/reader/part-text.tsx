import type { Block, Footnote, SearchResult } from "@almaktab/contracts";
import { memo, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Link } from "react-router";
import { paths, useGet } from "../api.ts";
import { introduces, isVerse, layers, paragraphs, quiet, referencesFrom, searchable, withReferences, type Laid, type Layer, type Paragraph, type Shown, type Unit } from "../lib/passages.ts";
import { topicPath } from "../lib/progress.ts";
import { Spinner } from "../components/messages.tsx";
import { TRANSLATIONS } from "../lib/settings.ts";
import { count, pieces, withoutBullet, withoutHarakat } from "../lib/text.ts";
import { noteLinks, useClicked, useLinked, useNarrow } from "./note-links.ts";

/** Latin script in these books is Roman Urdu. */
const htmlLang = (lang: string) => (lang === "en" ? "ur-Latn" : lang === "ar" || lang === "ur" ? lang : undefined);

export interface Reading {
  bookId: number;
  topic: number;
  harakat: boolean;
  /** The block or footnote the address leads to. */
  target: number | null;
}

/** A passage: the Arabic, its footnotes in the margin beside it, and the chosen translations under it. */
export const Passage = memo(function Passage({ unit, notes, shown, ...reading }: { unit: Unit; notes: Laid["notes"]; shown: Shown } & Reading) {
  const seen = layers(unit, shown);
  const visible = new Set(seen.flatMap((l) => l.blocks.map((b) => b.id)));
  // the footnotes of a translation that is not shown still belong to the passage
  const hidden = unit.blocks.filter((b) => !visible.has(b.id)).flatMap((b) => notes.get(b.id) ?? []);
  return (
    <div className="passage">
      {seen.map((layer, i) => <LayerText key={layer.lang} layer={layer} notes={notes} extra={i === 0 ? hidden : []} {...reading} />)}
    </div>
  );
});

function LayerText({ layer, notes, extra, ...reading }: { layer: Layer; notes: Laid["notes"]; extra: Footnote[] } & Reading) {
  const name = layer.translation && TRANSLATIONS.find(([key]) => key === layer.lang);
  return (
    <div className={`layer ${layer.lang}${layer.translation ? " translation" : ""}`}>
      {paragraphs(layer.blocks).map((p, i, all) => (
        <div className={`block${introduces(p) ? " intro" : ""}${isVerse(p, all[i - 1]) ? " verse" : ""}`} key={p.blocks[0]!.id}>
          <Notes notes={[...p.blocks.flatMap((b) => notes.get(b.id) ?? []), ...(i === all.length - 1 ? extra : [])]} {...reading} />
          {i === 0 && name && <span className="label" lang={name[2] === "ur" ? "ur" : undefined}>{name[1]}</span>}
          <ParagraphText paragraph={p} {...reading} />
        </div>
      ))}
    </div>
  );
}

function ParagraphText({ paragraph, ...reading }: { paragraph: Paragraph } & Reading) {
  const { blocks } = paragraph;
  const [word, setWord] = useState<{ word: string; at: string } | null>(null);
  const { lang, dir } = blocks[0]!;
  const kind = ["ar", "ur", "en"].includes(lang) ? lang : lang === "mixed" ? "ur" : "und";
  const tap = (e: MouseEvent) => {
    const el = (e.target as Element).closest<HTMLElement>("[data-w]");
    if (!el || String(getSelection())) return; // selecting text is not asking about a word
    const { w, at } = el.dataset as { w: string; at: string };
    setWord(word?.at === at ? null : { word: w, at });
  };
  return (
    <>
      <p className={`t ${kind}${quiet(paragraph) ? " quiet" : ""}${blocks.some((b) => b.id === reading.target) ? " target" : ""}`}
        lang={htmlLang(lang)} dir={dir} onClick={lang === "ar" ? tap : undefined}>
        {blocks.map((b, i) => <span id={`b${b.id}`} key={b.id}>{i > 0 && " "}<BlockText block={b} words={lang === "ar"} open={word?.at} {...reading} /></span>)}
      </p>
      {word && <Everywhere word={word.word} block={blocks[0]!.id} {...reading} />}
    </>
  );
}

/** A block's text with its footnote markers, and its references set apart from the words. */
export function BlockText({ block, words = false, open, harakat }: { block: Block; words?: boolean; open?: string } & Pick<Reading, "harakat">) {
  const end = referencesFrom(block);
  const bullet = block.kind === "list_item";
  const inside = <T extends { start: number }>(marks: T[]) => marks.filter((m) => m.start < end);
  const cut = { text: block.text.slice(0, end), footnoteRefs: inside(block.footnoteRefs), quranRefs: inside(block.quranRefs) };
  const vowels = (s: string) => (block.lang === "ar" && !harakat ? withoutHarakat(s) : s);
  return (
    <>
      {pieces(cut).map((p, i): ReactNode => {
        if (p.kind === "marker") {
          const id = p.footnoteId;
          if (id === null && !/[\d٠-٩۰-۹]/.test(p.text)) return vowels(p.text); // letters taken for a marker
          return id === null ? <span key={i} className="marker lost">{p.text}</span>
            : <Marker key={i} id={id}>{p.text}</Marker>;
        }
        const text = vowels(i === 0 && !bullet ? withoutBullet(p.text) : p.text);
        const parts = p.kind === "reference" ? [{ text, reference: true }] : withReferences(text);
        return parts.map((s, k) => {
          if (s.reference) return <span className="ref" key={`${i}.${k}`}>{s.text}</span>;
          if (!words) return s.text;
          return s.text.split(/(\s+)/).map((word, j) => {
            const w = searchable(word), at = `${block.id}.${i}.${k}.${j}`;
            return w ? <span key={at} data-w={w} data-at={at} className={open === at ? "w on" : "w"}>{word}</span> : word;
          });
        });
      })}
      {end < block.text.length && <span className="ref">{vowels(block.text.slice(end))}</span>}
    </>
  );
}

/** How often a word of the text stands in all books, and the way there. */
function Everywhere({ word, block, bookId, topic }: { word: string; block: number } & Reading) {
  const { data, error } = useGet<SearchResult>(paths.search(word, null));
  // so that Back returns to this passage, not only to its topic
  const remember = () => history.replaceState(history.state, "", `${topicPath(bookId, topic)}#b${block}`);
  return (
    <div className="everywhere" dir="rtl" role="status">
      {!data && !error && <span dir="ltr" className="loading"><Spinner />Looking in all books…</span>}
      {data && <span dir="ltr">{data.totalIsMinimum && "More than "}{count(data.total, "passage")} in {count(data.books.length, "book")}</span>}
      {(error || (data && data.total > 0)) && <Link dir="ltr" className="link" to={`/search?q=${encodeURIComponent(word)}`} onClick={remember}>{error ? "Search for this word" : "See them all"}</Link>}
    </div>
  );
}

function Marker({ id, children }: { id: number; children: string }) {
  const on = useLinked(id);
  return <button className={`marker${on ? " on" : ""}`} data-marker={id} aria-label={`Footnote ${children}`}
    onPointerEnter={(e) => { if (e.pointerType === "mouse") noteLinks.point(id); }} onPointerLeave={() => noteLinks.point(null)}
    onClick={(e) => { e.stopPropagation(); noteLinks.click(id); }}>{children}</button>;
}

/** Footnotes, open: in the margin beside their text; in one column under it, in a drawer that can be closed. */
export function Notes({ notes, ...reading }: { notes: Footnote[] } & Reading) {
  const narrow = useNarrow();
  const [open, setOpen] = useState(true);
  if (!notes.length) return null;
  const all = notes.map((n) => <Note key={n.id} note={n} show={() => setOpen(true)} {...reading} />);
  if (!narrow) return <aside className="notes" aria-label="Footnotes">{all}</aside>;
  return (
    <aside className="notes" aria-label="Footnotes">
      <button className="mono" aria-expanded={open} onClick={() => setOpen(!open)}><span>{count(notes.length, "footnote")}</span><span aria-hidden="true">{open ? "−" : "+"}</span></button>
      <div hidden={!open}>{all}</div>
    </aside>
  );
}

function Note({ note, harakat, target, show }: { note: Footnote; show: () => void } & Reading) {
  const box = useRef<HTMLDivElement>(null);
  const on = useLinked(note.id), clicked = useClicked(note.id);
  const marker = () => document.querySelector<HTMLElement>(`[data-marker="${note.id}"]`);
  useEffect(() => {
    if (!clicked) return;
    show();
    requestAnimationFrame(() => box.current?.scrollIntoView({ block: "nearest" }));
  }, [clicked]);
  // the lit piece of the spine reaches from the marker's line to the note, also where notes had to move down
  useLayoutEffect(() => {
    const from = on && marker()?.getBoundingClientRect(), own = box.current!.getBoundingClientRect();
    if (!from) return;
    const middle = (from.top + from.bottom) / 2;
    box.current!.style.setProperty("--up", `${Math.min(0, middle - own.top)}px`);
    box.current!.style.setProperty("--down", `${Math.min(0, own.bottom - middle)}px`);
  }, [on]);
  const text = withoutBullet(harakat || note.lang !== "ar" ? note.text : withoutHarakat(note.text));
  return (
    <div className={`note${on ? " on" : ""}${target === note.id ? " target" : ""}`} ref={box} id={`b${note.id}`} dir={note.dir}
      onPointerEnter={(e) => { if (e.pointerType === "mouse") noteLinks.point(note.id); }} onPointerLeave={() => noteLinks.point(null)}>
      <p lang={htmlLang(note.lang)}>
        {note.label && <button className="label" aria-label={`Footnote ${note.label}: back to the text`}
          onClick={() => { noteLinks.click(note.id); marker()?.scrollIntoView({ block: "nearest" }); }}>{note.label}</button>}
        {withReferences(text).map((s, i) => (s.reference ? <span className="ref" key={i}>{s.text}</span> : s.text))}
      </p>
    </div>
  );
}
