import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { PageWindow, SearchHit, SearchResult } from "@almaktab/contracts";
import pg from "pg";
import { buildApp } from "../src/app.ts";
import { config } from "../src/config.ts";
import { fold } from "../src/lib/fold.ts";
import { findHighlights, parseQuery, withPrefixes } from "../src/modules/search/query.ts";

test("prefixes are attached the way Arabic writes them", () => {
  const forms = withPrefixes("صلاه");
  assert.equal(forms[0], "صلاه");
  for (const w of ["الصلاه", "والصلاه", "بالصلاه", "للصلاه", "فبالصلاه", "وصلاه", "لصلاه"]) assert.ok(forms.includes(w), w);
  assert.ok(withPrefixes("الله").includes("لله") && withPrefixes("الله").includes("والله"));
  assert.ok(withPrefixes("لغه").includes("للغه") && withPrefixes("الناس").includes("للناس"));
  assert.ok(!withPrefixes("الصلاه").includes("صلاه")); // typed with the article: keep it
  assert.ok(!withPrefixes("رب").includes("كرب") && withPrefixes("رب").includes("الرب"));
  assert.deepEqual(withPrefixes("abc"), ["abc"]);
});

test("queries: words, quotes, exclusions, and input that tries to be tsquery syntax", () => {
  const terms = (q: string) => parseQuery(q)?.terms.map((t) => [t.negated, ...t.words.map((w) => w[0])]);
  assert.deepEqual(terms('كلاب "أهل النار" -الصلاة'), [[false, "كلاب"], [false, "اهل", "النار"], [true, "الصلاه"]]);
  assert.deepEqual(terms("«أهل النار» “من”"), [[false, "اهل", "النار"], [false, "من"]]);
  assert.deepEqual(terms('"أهل النار'), [[false, "اهل", "النار"]]); // quote still being typed
  assert.deepEqual(terms("الجنة-النار"), [[false, "الجنه"], [false, "النار"]]); // a hyphen inside is not "without"
  for (const q of ["", "  ", "-الله", '""', "َ ِ", "!&|()':*<->", "ـ"]) assert.equal(parseQuery(q), null, q);
  assert.deepEqual(terms("علم' | !x:* & ("), [[false, "علم"], [false, "x"]]);
  assert.equal(parseQuery("علم ".repeat(60))!.terms.length, 16);
});

test("words found together are marked together, and nothing else", () => {
  const marked = (q: string, text: string) => findHighlights(text, parseQuery(q)!.terms, []).map((s) => text.slice(s.start, s.end));
  const text = "عَنْ أُسَامَةَ رضي الله عنهما قَالَ: بَعَثَنَا رَسُولُ اللهِ ﷺ";
  assert.deepEqual(marked("عن اسامة رضي الله عنهما", text), ["عَنْ أُسَامَةَ رضي الله عنهما"]);
  assert.deepEqual(marked("رسول اسامة", text), ["أُسَامَةَ", "رَسُولُ"]);
});

test("highlights cover whole vocalised words and leave references alone", () => {
  const text = "طَلَبُ الْعِلْمِ (علم) [جامع بيان العلم 1421]";
  const ref = { start: text.indexOf("["), end: text.length };
  const spans = findHighlights(text, parseQuery("علم")!.terms, [ref]);
  assert.deepEqual(spans.map((s) => text.slice(s.start, s.end)), ["الْعِلْمِ", "علم"]);
});

const db = new pg.Pool({ connectionString: config.databaseUrl, connectionTimeoutMillis: 2000 });
const reachable = await db.query("SELECT 1").then(() => true, () => false);
after(() => db.end());

describe("search on the library", { skip: reachable ? false : "database not reachable" }, () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  before(async () => { app = await buildApp({ ...config, logLevel: "silent" }); });
  after(() => app.close());

  const search = async (q: string, more: Record<string, string | string[]> = {}): Promise<SearchResult> => {
    const res = await app.inject({ url: "/v1/search", query: { q, ...more } });
    assert.equal(res.statusCode, 200, res.body);
    return res.json();
  };
  const all = async (q: string, more = {}): Promise<SearchHit[]> => {
    const hits: SearchHit[] = [];
    for (let cursor: string | null | undefined; cursor !== null;) {
      const page: SearchResult = await search(q, { limit: "50", ...more, ...(cursor && { cursor }) });
      hits.push(...page.hits);
      cursor = page.nextCursor;
    }
    return hits;
  };
  const key = (h: SearchHit) => `${h.book.id}/${h.kind}/${h.blockIds.join()}`;

  test("a hadith split over lines is one hit with all its details", async () => {
    const { total, hits: [hit] } = await search("الساعة يتقارب الزمان كالشهر كالجمعة");
    assert.equal(total, 1);
    assert.equal(hit!.book.name, "Waqt-ki-Tanzeem");
    assert.deepEqual(hit!.pages, [6]);
    assert.deepEqual(hit!.section!.title, { ur: "قرب قیامت اور وقت کی بے برکتی", ar: null, roman: "Qurb e qiyaamat aur waqt ki be-barkati" });
    assert.deepEqual(hit!.references.map((r) => [r.raw, r.grade, r.items]), [
      ["[صحيح الجامع 7422] (صحيح)", "صحيح", [{ source: "صحيح الجامع", number: "7422" }]]]);
    assert.equal(hit!.footnotes[0]!.label, "1");
  });

  test("results equal a plain scan of every passage, and paging repeats or loses nothing", async () => {
    const { rows } = await db.query("SELECT work_id, kind, block_ordinals, text_search FROM passages");
    for (const q of ["خوارج", "الله", "انما الاعمال", '"أهل السنة"', "السنة -الجماعة", "عِلْم", '"رسول الله" الجنة']) {
      const { terms } = parseQuery(q)!;
      const wanted = rows.filter((r) => {
        const words: string[] = r.text_search.split(" ");
        return terms.every(({ words: seq, negated }) =>
          words.some((_, i) => seq.every((forms, k) => forms.includes(words[i + k]!))) !== negated);
      }).map((r) => `${r.work_id}/${r.kind}/${r.block_ordinals.join()}`);
      const got = (await all(q)).map(key);
      assert.equal(new Set(got).size, got.length, `${q}: repeated`);
      assert.deepEqual(got.toSorted(), wanted.toSorted(), q);
      const first = await search(q);
      assert.equal(first.total, wanted.length);
      assert.equal(first.books.reduce((n, b) => n + b.hits, 0), wanted.length);
    }
  });

  test("every hit is highlighted, exact ones come first, offsets are right", async () => {
    for (const q of ["خوارج", '"رسول الله"', "الجنة النار"]) {
      const forms = new Set(parseQuery(q)!.terms.flatMap((t) => t.words.flat()));
      const hits = await all(q);
      assert.deepEqual(hits.map((h) => h.exact), hits.map((h) => h.exact).toSorted((a, b) => Number(b) - Number(a)));
      for (const h of hits) {
        assert.ok(h.highlights.length > 0, key(h));
        for (const s of h.highlights) {
          assert.ok(fold(h.text.slice(s.start, s.end)).split(" ").some((w) => forms.has(w)), h.text.slice(s.start, s.end));
        }
        for (const r of h.references) assert.equal(h.text.slice(r.start, r.end), r.raw);
        for (const f of h.footnotes) for (const r of f.references) assert.equal(f.text.slice(r.start, r.end), r.raw);
      }
    }
  });

  test("a hit leads to its place in the reader", async () => {
    for (const q of ["الخوارج", "الصبر"]) {
      for (const h of (await search(q)).hits) {
        const { pages, edition } = (await app.inject(
          `/v1/books/${h.book.id}/pages?from=${h.pages[0]}&limit=${h.pages.length}`)).json<PageWindow>();
        assert.equal(edition, h.book.edition);
        const blocks = new Map(pages.flatMap((p) => [...p.blocks, ...p.footnotes]).map((b) => [b.id, b.text]));
        assert.equal(h.blockIds.map((id) => blocks.get(id)).join("\n"), h.text);
        if (h.annotates) assert.ok(h.kind === "footnote" && h.annotates.text.length > 0 && h.label);
      }
    }
  });

  test("bookId narrows the search; one or several", async () => {
    const { books } = await search("الله");
    const [a, b] = books;
    assert.equal((await search("الله", { bookId: String(a!.id) })).total, a!.hits);
    assert.equal((await search("الله", { bookId: [String(a!.id), String(b!.id)] })).total, a!.hits + b!.hits);
    assert.deepEqual((await search("الله", { bookId: "999999" })).hits, []);
  });

  test("mistakes get a clear answer", async () => {
    for (const query of [{}, { q: "" }, { q: "-الله" }, { q: "!!!" }, { q: "x".repeat(301) }, { q: "علم", limit: "51" },
      { q: "علم", cursor: "nonsense" }, { q: "علم", bookId: "x" }] as Record<string, string>[]) {
      const res = await app.inject({ url: "/v1/search", query });
      assert.equal(res.statusCode, 400, JSON.stringify(query));
      assert.ok(res.json().message);
    }
    assert.deepEqual((await search("قسطنطينيات")).hits, []);
  });
});
