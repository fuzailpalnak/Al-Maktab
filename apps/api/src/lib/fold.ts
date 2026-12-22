/**
 * Search folding: the same text whatever the harakat, letter variant (ي ى ی, ك ک, ه ہ ة), digit
 * style or apostrophe. Must equal `to_search` in services/extractor (extract/text.py), which folds
 * the index; packages/contracts/fixtures/search-folding.json holds both to it.
 */
const LETTERS: Record<string, string> = {
  ٱ: "ا", ٲ: "ا", ٳ: "ا",
  ى: "ي", ی: "ي", ې: "ي", ے: "ي",
  ک: "ك", ڪ: "ك", ہ: "ه", ھ: "ه", ة: "ه", ۃ: "ه", ۄ: "و",
  ء: "", ـ: "",
  "\u200c": "", "\u200d": "", "\u200e": "", "\u200f": "", "\ufeff": "",
  "'": "", "’": "", "‘": "", "ʿ": "", "ʾ": "", "`": "",
};
const cache = new Map<string, string>();

/** One code point folded: "" if dropped, " " if it separates words, several letters for ﷺ. */
function foldChar(ch: string): string {
  let folded = cache.get(ch);
  if (folded === undefined) {
    folded = "";
    for (const c of ch.normalize("NFKD").replace(/[\p{Mn}\p{Me}]/gu, "")) {
      const digit = /[٠-٩۰-۹]/.test(c) ? String(c.charCodeAt(0) & 0xf) : undefined;
      folded += digit ?? LETTERS[c] ?? c.toLowerCase();
    }
    folded = folded.replace(/[^\p{L}\p{N}]+/gu, " ");
    if (cache.size < 5000) cache.set(ch, folded);
  }
  return folded;
}

export function fold(text: string): string {
  let out = "";
  for (const ch of text) out += foldChar(ch);
  return out.replace(/ +/g, " ").trim();
}

export interface Word {
  text: string; // folded
  start: number; // where it stands in the original text (UTF-16), marks included
  end: number;
}

/** The folded words of a text with their places in it, so matches can be shown on the original. */
export function foldedWords(text: string): Word[] {
  const words: Word[] = [];
  let word: Word | null = null;
  let at = 0;
  for (const ch of text) {
    const next = at + ch.length;
    const folded = foldChar(ch);
    if (folded === "" && word) word.end = next; // a mark on the word's last letter, or a dropped letter
    for (const c of folded) {
      if (c === " ") {
        word = null;
      } else if (word) {
        word.text += c;
        word.end = next;
      } else {
        words.push(word = { text: c, start: at, end: next });
      }
    }
    at = next;
  }
  return words;
}
