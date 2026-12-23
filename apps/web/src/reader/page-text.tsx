import type { Block, Footnote, Page } from "@almaktab/contracts";
import { memo, useState } from "react";
import { isQuiet, pieces, withoutBullet, withoutHarakat } from "../lib/text.ts";
import type { Settings } from "../lib/settings.ts";

/** Latin script in these books is Roman Urdu. */
const htmlLang = (lang: string) => (lang === "en" ? "ur-Latn" : lang === "ar" || lang === "ur" ? lang : undefined);

interface Props {
  page: Page;
  /** Footnotes of every loaded page by id: a few stand on the page after their marker. */
  notes: Map<number, Footnote>;
  /** Footnotes some marker leads to. */
  linked: Set<number>;
  show: Pick<Settings, "ar" | "ur" | "en" | "harakat">;
  target: number | null;
}

/** One page's blocks, each with its footnotes beside it. */
export const PageText = memo(function PageText({ page, notes, linked, show, target }: Props) {
  const placed = new Set<number>();
  const shown = page.blocks.filter((b) => b.kind === "heading" || (b.lang === "ar" ? show.ar : b.lang === "ur" ? show.ur : b.lang === "en" ? show.en : true));
  // a footnote whose marker could not be read still belongs to the page
  const loose = page.footnotes.filter((n) => !linked.has(n.id));
  return (
    <>
      {shown.map((block, i) => {
        const before = shown[i - 1];
        const own = block.footnoteRefs.flatMap((r) => {
          const note = r.footnoteId === null ? undefined : notes.get(r.footnoteId);
          if (!note || placed.has(note.id)) return [];
          placed.add(note.id);
          return [{ note, label: r.label }];
        });
        const underHead = before?.kind === "heading" && before.lang !== "en" && block.lang === "en" && block.kind !== "heading" && block.text.length <= 120;
        return <BlockText key={block.id} block={block} notes={own} known={notes} harakat={show.harakat} target={target}
          space={!!before && !underHead && (before.lang !== block.lang || before.kind === "heading" || block.kind === "heading")} underHead={underHead} />;
      })}
      {loose.map((n) => <div className="block" key={n.id}><Note note={n} label={n.label ?? ""} open harakat={show.harakat} onToggle={() => {}} target={target === n.id} /></div>)}
    </>
  );
});

function BlockText({ block, notes, known, harakat, space, underHead, target }: {
  block: Block; notes: { note: Footnote; label: string }[]; known: Map<number, Footnote>;
  harakat: boolean; space: boolean; underHead: boolean; target: number | null;
}) {
  const [open, setOpen] = useState<number | null>(() => notes.find((n) => n.note.id === target)?.note.id ?? null);
  const head = block.kind === "heading";
  const text = (s: string) => (block.lang === "ar" && !harakat ? withoutHarakat(s) : s);
  const kind = ["ar", "ur", "en"].includes(block.lang) ? block.lang : block.lang === "mixed" ? "ur" : "und";
  const look = ["t", kind, head && "head", head && (block.level ?? 1) > 2 && "small", underHead && "under-head", !head && !underHead && isQuiet(block.text) && "quiet"].filter(Boolean).join(" ");
  const Tag = head ? "h2" : "p";
  return (
    <div className={`block${space ? " space" : ""}${block.id === target ? " target" : ""}`} id={`b${block.id}`}>
      {notes.map(({ note, label }) => (
        <Note key={note.id} note={note} label={label} open={open === note.id} harakat={harakat} target={note.id === target}
          onToggle={() => setOpen(open === note.id ? null : note.id)} />
      ))}
      <Tag className={look} lang={htmlLang(block.lang)} dir={block.dir}>
        {pieces(block).map((p, i) => {
          const s = text(i === 0 && (head || block.kind === "list_item") ? withoutBullet(p.text) : p.text);
          if (p.kind !== "marker") return p.kind === "text" ? s : <span className={s.length < 32 ? "ref short" : "ref"} key={i}>{s}</span>;
          const note = p.footnoteId === null ? undefined : known.get(p.footnoteId);
          return note
            ? <button key={i} className="marker" aria-label={`Footnote ${p.text}`} aria-expanded={open === note.id} onClick={() => setOpen(open === note.id ? null : note.id)}>{p.text}</button>
            : <span key={i} className="marker lost">{p.text}</span>;
        })}
      </Tag>
    </div>
  );
}

const LONG = 380;
function Note({ note, label, open, harakat, onToggle, target }: {
  note: Footnote; label: string; open: boolean; harakat: boolean; onToggle: () => void; target: boolean;
}) {
  const [whole, setWhole] = useState(target);
  const long = note.text.length > LONG;
  const full = open || whole;
  return (
    <aside className={`note${open ? " open" : ""}`} id={`b${note.id}`} aria-label={`Footnote ${label}`}>
      <div dir={note.dir}>
        <span className="label">{label}</span>
        <p lang={htmlLang(note.lang)} className={long && !full ? "cut" : undefined}>{harakat ? note.text : withoutHarakat(note.text)}</p>
      </div>
      {long && <button className="under" aria-expanded={full} onClick={() => { if (open) onToggle(); setWhole(!full); }}>{full ? "Show less" : "Whole note"}</button>}
    </aside>
  );
}
