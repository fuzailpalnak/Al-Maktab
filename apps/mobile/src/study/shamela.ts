/** How books of al-Maktaba al-Shamela (shamela.ws) are read: their lists, contents and pages, made into what the reader shows. No network and no database here. */
import type { StudyLine, StudySection, StudyUnit } from "@almaktab/contracts";
import { fold, isQuiet } from "@almaktab/reading";

/** Books of Shamela have their number there on top of this one. Our own library stays far below it. */
export const SHAMELA = 1_000_000_000;
export const isShamela = (bookId: number) => bookId > SHAMELA;

export interface Found { id: number; title: string; /** Its search does not tell this: undefined until the book's own page was asked */ author?: string }
/** A line of the contents. `node`: there is more inside it, which has to be asked for. */
export interface Chapter { title: string; page: number; node: number | null }
export interface Card { title: string; author: string | null; chapters: Chapter[] }
/** One page as Shamela gives it. `page` is its number there, which is not the printed one. */
export interface Page { page: number; title: string; html: string }
/** Pages that are fetched and kept together. */
export interface Part { page: number; end: number }

/** Signs for a whole phrase that our Arabic typeface does not have, in words. */
const SIGNS: Record<string, string> = {
  "\uFD40": "رحمه الله", "\uFD41": "رضي الله عنه", "\uFD42": "رضي الله عنها", "\uFD43": "رضي الله عنهم", "\uFD44": "رضي الله عنهما", "\uFD45": "رضي الله عنهن",
  "\uFD46": "صلى الله عليه وآله", "\uFD47": "عليه السلام", "\uFD48": "عليهم السلام", "\uFD49": "عليهما السلام", "\uFD4A": "عليه الصلاة والسلام", "\uFD4B": "قدس سره",
  "\uFD4C": "صلى الله عليه وآله وسلم", "\uFD4D": "عليها السلام", "\uFD4E": "تبارك وتعالى", "\uFD4F": "رحمهم الله", "\uFDCF": "سلامه علينا", "\uFDFE": "سبحانه وتعالى", "\uFDFF": "عز وجل",
};
const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", laquo: "«", raquo: "»" };
const decode = (text: string) => text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, ten?: string, hex?: string, name?: string) => {
  const code = ten ? Number(ten) : hex ? parseInt(hex, 16) : null;
  return code === null ? NAMED[name!.toLowerCase()] ?? all : code <= 0x10ffff ? String.fromCodePoint(code) : "";
});
const plain = (html: string) => decode(html.replace(/<[^>]*>/g, "")).replace(/[\uFD40-\uFD4F\uFDCF\uFDFE\uFDFF]/g, (c) => ` ${SIGNS[c] ?? c} `).replace(/⦗[^⦘]*⦘/g, " ");
const tidy = (text: string) => text.replace(/\s+/g, " ").replace(/ (?=[.،؛:؟!»)])/g, "").trim();
const lineOf = (html: string) => tidy(plain(html));
const countWords = (text: string) => text.split(" ").filter(Boolean).length;

/** Shamela knows only the Arabic forms of letters that an Urdu or Persian keyboard writes in its own way. */
export const forShamela = (typed: string) => typed.replace(/[\u064B-\u0652\u0670ـ]/g, "").replace(/[یې]/g, "ي").replace(/ک/g, "ك").replace(/[ہھ]/g, "ه").replace(/ۃ/g, "ة").replace(/\s+/g, " ").trim();
/** Names that match what was typed. The first of the list is Shamela's "all books". */
export function readFound(json: string): Found[] {
  const items = (JSON.parse(json) as { results?: { items?: { id: string; text: string }[] } }).results?.items ?? [];
  return items.flatMap(({ id, text }) => (Number(id) > 0 && text ? [{ id: SHAMELA + Number(id), title: lineOf(text) }] : []));
}
/** A place in a book that has the words searched for, with what stands around them. */
export interface Passage { book: number; page: number; title: string; author: string | null; /** Volume and printed page */ ref: string | null; text: string }
/** What the search in all books answers. It always finds something: whether it fits has to be seen by its words (`fits` in said.ts). */
export function readPassages(html: string): Passage[] {
  return [...html.matchAll(/<article class="srch-result">([\s\S]*?)<\/article>/g)].flatMap(([, one]) => {
    const at = /href="[^"]*\/book\/(\d+)\/(\d+)/.exec(one!), title = lineOf(/class="text-primaryy">([\s\S]*?)<\/span>/.exec(one!)?.[1] ?? "");
    const text = lineOf((/class="srch-snippet-text">([\s\S]*?)<\/span>/.exec(one!)?.[1] ?? "").replace(/\s*\([\d٠-٩]{1,3}\)/g, ""));
    if (!at || !title || !text) return [];
    const author = lineOf(/class="text-gray">([\s\S]*?)<\/span>/.exec(one!)?.[1] ?? "").replace(/^\[|\]$/g, ""), ref = lineOf(/srch-page-ref">([\s\S]*?)<\/span>/.exec(one!)?.[1] ?? "");
    const volume = /ج\s*(\d+)/.exec(ref)?.[1], page = /ص\s*(\d+)/.exec(ref)?.[1];
    return [{ book: Number(at[1]), page: Number(at[2]), title, author: author || null, ref: page ? `${volume ? `vol. ${volume}, ` : ""}p. ${page}` : null, text }];
  });
}
/** The paragraphs of one page, without its footnotes. */
export const paragraphsIn = (page: Page): string[] => paragraphsOf(page).text.map((t) => tidy(t.replace(/\s*\([\d٠-٩]{1,3}\)/g, "")));

/** The contents, or those inside one line of them. */
export function readChapters(html: string): Chapter[] {
  return [...html.matchAll(/<li>((?:(?!<li>|<a )[\s\S])*)<a href="[^"]*\/book\/\d+\/(\d+)[^"]*"[^>]*>([\s\S]*?)<\/a>/g)].flatMap(([, before, page, title]) => {
    const node = /data-id="(\d+)"/.exec(before!)?.[1], text = lineOf(title!);
    return text ? [{ title: text, page: Number(page), node: node ? Number(node) : null }] : [];
  });
}
/** The first page of a book: what it is called, whose it is, and its contents. */
export function readCard(html: string): Card | null {
  const title = lineOf(/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? "").replace(/^كتاب (?=\S)/, ""); // set before every name
  if (!title) return null;
  const author = lineOf(/<p class="page-sub">[\s\S]*?<a href="[^"]*\/author\/\d+"[^>]*>([\s\S]*?)<\/a>/.exec(html)?.[1] ?? "");
  const at = html.indexOf('class="betaka-index"');
  return { title, author: author || null, chapters: at < 0 ? [] : readChapters(html.slice(at)) };
}
/** The number of the last page, from the links on any page of the book. */
export const readLast = (html: string, shamelaId: number) => Math.max(0, ...[...html.matchAll(new RegExp(`/book/${shamelaId}/(\\d+)`, "g"))].map((m) => Number(m[1])));
export function readPage(json: string): Page {
  const { pageId, title, nass } = JSON.parse(json) as { pageId: number; title?: string | null; nass?: string };
  return { page: Number(pageId), title: lineOf(title ?? ""), html: nass ?? "" };
}

/** Up to here a book comes whole; a longer one comes part by part. */
export const WHOLE = 200;
const MOST = 30, LEAST = 12;
/** Parts begin where chapters do. Long chapters are cut, and short ones come together with the next. */
export function partsOf(chapters: Pick<Chapter, "page">[], last: number): Part[] {
  const starts = [...new Set([1, ...chapters.map((c) => c.page)])].filter((p) => p >= 1 && p <= last).sort((a, b) => a - b), parts: Part[] = [];
  let from = 1;
  for (const next of [...starts.slice(1), last + 1]) {
    if (next - from < LEAST && next <= last) continue;
    for (; from < next; from = parts.at(-1)!.end + 1) parts.push({ page: from, end: Math.min(from + MOST, next) - 1 });
  }
  return parts;
}

/** Which page a key stands on: s:<book>:<page>… and p:<book>:<page>:…, so that it can be fetched again on a new phone. */
export const pageOfKey = (key: string) => { const n = /^[sp]:\d+:(\d+)/.exec(key)?.[1]; return n ? Number(n) : null; };

/** Short and the same everywhere; it only has to tell the texts of one page apart. */
function hash(text: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

type Footnote = StudyUnit["footnotes"][number];
interface Paragraph { page: number; lines: string[]; notes: Footnote[]; joined: boolean }

/** The paragraphs of a page, and the footnotes under them. */
function paragraphsOf({ html }: Page): { text: string[]; under: string[] } {
  const text: string[] = [], under: string[] = [];
  let notes = false, within = false;
  for (const piece of html.replace(/<a [^>]*href="#[^"]*"[^>]*>[\s\S]*?<\/a>/g, "").split(/(<\/?(?:p|div|h\d|hr|ul|ol|li|table|tr)\b[^>]*>)/)) {
    if (/^<p\b[^>]*hamesh/.test(piece)) within = true;
    else if (/^<\/p/.test(piece)) within = false;
    if (/^<\/?(?:p|div|h\d|hr|ul|ol|li|table|tr)\b/.test(piece)) continue;
    const own = piece.replace(/<br\s*\/?>/g, "\n").split("\n").map(lineOf).filter(Boolean).join("\n");
    if (/^_{5,}$/.test(own)) notes = true;
    else if (own) (within || notes ? under : text).push(own);
  }
  return { text, under: under.flatMap((u) => u.split("\n")) };
}
const LABEL = /^\(([\d٠-٩]{1,3})\)\s*/;
function footnotesOf(lines: string[]): { label: string | null; text: string }[] {
  const out: { label: string | null; text: string }[] = [];
  for (const line of lines) {
    const label = LABEL.exec(line);
    if (label) out.push({ label: label[1]!, text: line.slice(label[0].length) });
    else if (out.length) out.at(-1)!.text += `\n${line}`;
    else out.push({ label: null, text: line }); // goes on from the page before
  }
  return out;
}
/** Lines without the numbers of their footnotes, and after which word each stood. Numbers that have no footnote stay. */
function withoutMarks(lines: string[], known: Map<string, string>): { lines: string[]; notes: Footnote[] } {
  const notes: Footnote[] = [], out: string[] = [];
  let before = 0;
  for (const line of lines) {
    let kept = "", from = 0;
    for (const m of line.matchAll(/\s*\(([\d٠-٩]{1,3})\)/g)) {
      const text = known.get(m[1]!);
      if (text === undefined) continue;
      known.delete(m[1]!);
      kept += line.slice(from, m.index);
      from = m.index + m[0].length;
      notes.push({ label: m[1]!, lang: "ar", text, word: Math.max(0, before + countWords(tidy(kept)) - 1) });
    }
    kept = tidy(kept + line.slice(from));
    if (kept) out.push(kept);
    before += countWords(kept);
  }
  return { lines: out, notes };
}

export interface About {
  bookId: number; title: string; chapters: Pick<Chapter, "title" | "page">[];
  /** What the page before is under, when the pages do not begin with a chapter */ before: string | null;
}
/**
 * Pages that follow each other as sections of texts. Shamela says of each page which title it is under, and prints most titles
 * in the text as well: there they are taken out, and the section begins at that place.
 */
export function sectionsOf(pages: Page[], { bookId, title: bookTitle, chapters, before }: About): StudySection[] {
  const same = (a: string, b: string) => fold(a) === fold(b), out: { section: StudySection; paragraphs: Paragraph[] }[] = [], seen = new Map<number, number>();
  const tops = new Map<number, string[]>();
  for (const c of chapters) tops.set(c.page, [...(tops.get(c.page) ?? []), c.title]);
  let current = before;
  const begin = (title: string | null, page: number) => {
    const nth = (seen.get(page) ?? 0) + 1;
    seen.set(page, nth);
    const top = !chapters.length || title === null || !!tops.get(page)?.some((t) => same(t, title));
    out.push({ section: { key: `s:${bookId}:${page}${title === null ? "+" : nth > 1 ? `.${nth}` : ""}`, level: top ? 1 : 2, title: { ur: null, ar: title, roman: null }, page, units: [], lostPages: [] }, paragraphs: [] });
    if (title !== null) current = title;
  };
  pages.forEach((page, i) => {
    const { text, under } = paragraphsOf(page), footnotes = footnotesOf(under), known = new Map(footnotes.flatMap((f) => (f.label ? [[f.label, f.text] as const] : [])));
    const title = page.title || (current === null && !out.length ? bookTitle : ""), next = pages[i + 1]?.title;
    // the title this page is under, and one that begins further down on it: the next page is under that one
    const starts = [title, next].filter((t): t is string => !!t && !same(t, current ?? "")).filter((t, n, all) => all.findIndex((x) => same(x, t)) === n);
    const at = new Map<number, string>();
    for (const t of starts) {
      const where = text.findIndex((p, n) => p.length < 250 && same(p, t) && !at.has(n));
      if (where >= 0) at.set(where, t);
    }
    const printed = [...at].find(([, t]) => t === title)?.[0];
    // a basmalah or the like above the title belongs under it
    const top = title && !same(title, current ?? "") && (printed === undefined || text.slice(0, printed).join(" ").length < 60);
    if (top) begin(title, page.page);
    else if (!out.length) begin(null, page.page);
    let fresh = true; // nothing of this page yet
    const early = footnotes[0]?.label === null ? footnotes[0].text : "", last = out.at(-1)!.paragraphs.at(-1);
    if (early && last?.notes.length) last.notes.at(-1)!.text += `\n${early}`;
    text.forEach((p, n) => {
      const own = at.get(n);
      if (own !== undefined) { if (!(own === title && top)) begin(own, page.page); fresh = false; return; }
      const { lines, notes } = withoutMarks(p.split("\n"), known);
      if (!lines.length) return;
      const all = out.at(-1)!.paragraphs, above = all.at(-1);
      // a sentence that runs over the edge of the page; once only, as some books have no full stops at all
      const runsOn = fresh && above && above.page < page.page && !above.joined && !/[.!؟?:»)\]}﴾"…]$/.test(above.lines.at(-1)!) && !/^(?:[\d٠-٩]+\s*[-ـ–.]|[-[*•]|باب |فصل)/.test(lines[0]!);
      const introduced = !runsOn && above && /:$/.test(above.lines.at(-1)!) && above.lines.at(-1)!.length < 60;
      fresh = false;
      if (!above || !(runsOn || introduced)) { all.push({ page: page.page, lines, notes, joined: false }); return; }
      const so = above.lines.reduce((sum, l) => sum + countWords(l), 0);
      above.notes.push(...notes.map((f) => ({ ...f, word: f.word! + so })));
      if (runsOn) { above.lines.push(`${above.lines.pop()!} ${lines[0]!}`, ...lines.slice(1)); above.joined = true; } else above.lines.push(...lines);
    });
    // footnotes whose number is not in the text stand under the last one
    const end = out.at(-1)!.paragraphs.at(-1);
    if (end) end.notes.push(...[...known].map(([label, text]) => ({ label, lang: "ar", text, word: null })), ...(early && !last?.notes.length ? [{ label: null, lang: "ar", text: early, word: null }] : []));
  });
  return out.map(({ section, paragraphs }) => ({ ...section, units: paragraphs.map((p): StudyUnit => {
    const lines: StudyLine[] = p.lines.map((text) => ({ text, quiet: p.lines.length > 1 && isQuiet(text) }));
    return { key: `p:${bookId}:${p.page}:${hash(fold(p.lines.join(" ")))}`, lang: "ar", verse: null, page: p.page, lines, reference: null, translations: [], footnotes: p.notes, books: [] };
  }) }));
}
