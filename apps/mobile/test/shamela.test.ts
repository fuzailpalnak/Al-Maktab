import assert from "node:assert/strict";
import { test } from "node:test";
import { Shamela, type Get } from "../src/data/shamela.ts";
import { rowsOf, shownRows, wordsOf } from "../src/study/model.ts";
import { forShamela, pageOfKey, partsOf, readCard, readChapters, readFound, sectionsOf, SHAMELA, type Page } from "../src/study/shamela.ts";
import { book, freshStore, unit } from "./helpers.ts";

const p = (text: string, n = 1) => `<p><span class="anchor" id="np1_${n}"></span>${text}<a href="#np1_${n}" class="btn_tag" aria-label="نسخ"><span class="fa fa-copy"></span></a></p>`;
const BOOK = SHAMELA + 7;
const page = (n: number, title: string, ...html: string[]): Page => ({ page: n, title, html: html.join("") });
const read = (pages: Page[], before: string | null = null, chapters = [{ title: "الأول", page: 1 }]) => sectionsOf(pages, { bookId: BOOK, title: "كتاب", chapters, before });
const texts = (pages: Page[], before?: string | null) => read(pages, before).map((s) => [s.title.ar, s.units.map((u) => u.lines.map((l) => l.text).join("|"))]);

test("Shamela's lists: books, the card with its contents, and what is inside a chapter", () => {
  assert.deepEqual(readFound(`{"results":{"items":[{"id":"-1","text":"جميع الكتب"},{"id":"12836","text":"الأربعون النووية"}]}}`), [{ id: SHAMELA + 12836, title: "الأربعون النووية" }]);
  const card = readCard(`<ul><li><a href="https://shamela.ws/">x</a></li></ul><h1><a href="/book/7">كتاب التوحيد &amp; غيره</a></h1><p class="page-sub">تأليف: <a href="https://shamela.ws/author/5">فلان</a></p>
    <div class="betaka-index"><ul><li>-<a href="https://shamela.ws/book/7/1">المقدمة</a></li><li><button type="button" data-id="2" class="exp_bu"></button><a href="https://shamela.ws/book/7/5">الباب</a></li></ul></div>`)!;
  assert.deepEqual(card, { title: "التوحيد & غيره", author: "فلان", chapters: [{ title: "المقدمة", page: 1, node: null }, { title: "الباب", page: 5, node: 2 }] });
  assert.deepEqual(readChapters(`<ul></ul>`), []);
  assert.equal(forShamela(" صحیح  البخاری "), "صحيح البخاري", "as an Urdu keyboard writes it");
});

test("a printed title is not shown twice, and one inside a page begins its section there", () => {
  assert.deepEqual(texts([page(1, "الأول", p("﷽"), p('<span class="c4">[الأول]</span>'), p("نص."), p('<span class="c4">[الثاني]</span>'), p("آخر.")), page(2, "الثاني", p("تتمة."))]),
    [["الأول", ["﷽", "نص."]], ["الثاني", ["آخر.", "تتمة."]]]);
  const [first, second] = read([page(1, "الأول", p("نص.")), page(2, "فرع", p("نص."))]);
  assert.deepEqual([first!.level, second!.level, second!.key], [1, 2, `s:${BOOK}:2`]);
});

test("pages that go on under a title from before show no title, and are not taken for a cover", () => {
  const sections = read([page(31, "الأول", p("نص."))], "الأول"), book = { id: BOOK, title: { ur: null, ar: "كتاب", roman: null }, name: "كتاب", author: null, kind: "book", pageCount: 40, edition: 1, hasPdf: false, sections };
  assert.deepEqual(shownRows(book, new Set()).map((r) => [!!r.unit, r.cover]), [[true, false]]);
  assert.equal(pageOfKey(rowsOf(book)[1]!.key), 31);
  assert.equal(pageOfKey(sections[0]!.units[0]!.key), 31);
  assert.equal(pageOfKey("t:12"), null);
});

test("a sentence that runs over the page is one text; one that ends is not joined", () => {
  assert.deepEqual(texts([page(1, "الأول", p("كان يحب")), page(2, "الأول", p("أن يقرأ."), p("ثم.")), page(3, "الأول", p("بعد."))])[0]![1], ["كان يحب أن يقرأ.", "ثم.", "بعد."]);
  const endless = [1, 2, 3, 4].map((n) => page(n, "الأول", p(`بلا وقف ${n}`)));
  assert.equal(texts(endless)[0]![1]!.length, 2, "a book without full stops does not become one text");
});

test("footnotes stand after their word, other numbers in brackets stay, and signs our typeface lacks are written out", () => {
  const [section] = read([page(1, "الأول", p('قال ابن عمر \uFD44 في الآية (١٤٨) من الناس <span class="c2">(١)</span>. ثم جاء (٢)'), '<hr><p class="hamesh">(١) رواه البخاري.<br />وأحمد.<br />(٢) لسان.<br />(٣) بلا موضع.</p>')]);
  const unit = section!.units[0]!, words = wordsOf(unit);
  assert.equal(words.join(" "), "قال ابن عمر رضي الله عنهما في الآية (١٤٨) من الناس. ثم جاء");
  assert.deepEqual(unit.footnotes.map((f) => [f.label, f.word === null ? null : words[f.word], f.text]), [["١", "الناس.", "رواه البخاري.\nوأحمد."], ["٢", "جاء", "لسان."], ["٣", null, "بلا موضع."]]);
});

test("parts begin with chapters, cover every page once, and are never long", () => {
  const parts = partsOf([{ page: 5 }, { page: 7 }, { page: 60 }, { page: 200 }], 230);
  assert.deepEqual(parts.map((x) => x.page), parts.map((_, i) => (i ? parts[i - 1]!.end + 1 : 1)));
  assert.equal(parts.at(-1)!.end, 230);
  assert.ok(parts.every((x) => x.end - x.page < 30) && [60, 200].every((n) => parts.some((x) => x.page === n)));
  assert.deepEqual(partsOf([], 3), [{ page: 1, end: 3 }]);
});

/** A little Shamela with one book of `last` pages, a chapter on every tenth. */
function site(last: number) {
  const asked: string[] = [], state = { down: false, most: 0, now: 0 };
  const get: Get = async (path) => {
    asked.push(path);
    state.most = Math.max(state.most, ++state.now);
    await new Promise((r) => setTimeout(r, 1));
    state.now--;
    if (state.down) throw new Error("down");
    if (path === "/book/7") return `<h1>كتاب الكتاب</h1><div class="betaka-index">${Array.from({ length: Math.ceil(last / 10) }, (_, i) => `<li><a href="/book/7/${i * 10 + 1}">باب ${i + 1}</a></li>`).join("")}</div>`;
    if (path.startsWith("/book/7/")) return `<a href="/book/7/${last}#p1">آخر</a>`;
    const n = Number(/^\/ajax\/pageContent\/7\/(\d+)$/.exec(path)?.[1]);
    return n >= 1 && n <= last ? JSON.stringify({ pageId: n, title: `باب ${Math.ceil(n / 10)}`, nass: p(`نص الصفحة ${n}.`) }) : null;
  };
  return { asked, state, get };
}

test("a short book comes whole, and never more than four requests at a time", async () => {
  const store = await freshStore(), { get, state } = site(45), shamela = new Shamela(store, get), far: number[] = [];
  assert.deepEqual(await shamela.add(BOOK, "الكتاب", (f) => far.push(f)), { whole: true });
  assert.equal(far.at(-1), 1);
  assert.equal(state.most, 4);
  const book = (await store.book(BOOK))!;
  assert.deepEqual(book.sections.map((s) => s.title.ar), ["باب 1", "باب 2", "باب 3", "باب 4", "باب 5"]);
  assert.equal(book.sections.flatMap((s) => s.units).length, 45);
  assert.deepEqual((await store.shelf()).map((b) => [b.id, b.name]), [[BOOK, "الكتاب"]]);
});

test("without a connection nothing is left half there", async () => {
  const store = await freshStore(), { get, state } = site(45), shamela = new Shamela(store, get);
  state.down = true;
  await assert.rejects(shamela.add(BOOK, "الكتاب"));
  assert.deepEqual([await store.shelf(), await store.parts(BOOK)], [[], []]);
  state.down = false;
  assert.deepEqual(await shamela.add(BOOK, "الكتاب"), { whole: true });
});

test("a long book comes part by part; getting all of it goes on where it stopped", async () => {
  const store = await freshStore(), { get, state, asked } = site(300), shamela = new Shamela(store, get);
  assert.deepEqual(await shamela.add(BOOK, "الكتاب"), { whole: false });
  assert.equal(asked.length, 2, "only its contents");
  await Promise.all([shamela.part(BOOK, 3), shamela.part(BOOK, 3, false)]);
  assert.deepEqual((await store.parts(BOOK)).flatMap((x, i) => (x.here ? [i] : [])), [3]);
  await shamela.pages(BOOK, 111, 130);
  assert.ok((await store.parts(BOOK)).every((x) => x.here === (x.page <= 130 && x.end >= 111 || x.page === 61)), "an opened chapter comes to its end");
  state.down = true;
  await shamela.all(BOOK);
  assert.equal(shamela.getting(BOOK)!.failed, true);
  state.down = false;
  await shamela.all(BOOK);
  assert.equal(shamela.getting(BOOK), null);
  assert.equal((await store.book(BOOK))!.sections.flatMap((s) => s.units).length, 300);
});

test("notes on a long book open only the parts they stand on, and bring those parts back on a new phone", async () => {
  const { get } = site(300), one = await freshStore("a"), first = new Shamela(one, get);
  await first.add(BOOK, "الكتاب");
  await first.part(BOOK, 4); await first.part(BOOK, 5);
  const [text] = (await one.partOf(BOOK, 4))![0]!.units, notebook = await one.start(BOOK, "X"), note = { from: null, to: null, quote: "", heading: "h", body: "b" };
  await one.addNote({ ...note, notebooks: [notebook], target: text!.key });
  assert.deepEqual((await one.notedTexts()).map((t) => t.text), [text!.lines[0]!.text]);
  assert.equal((await one.textOf(text!.key))!.unit!.key, text!.key);
  await one.db.exec("DELETE FROM texts"); // as after an update that lists them anew
  await one.indexOld();
  assert.deepEqual((await one.notedTexts()).map((t) => t.text), [text!.lines[0]!.text]);
  const studied = (await one.book(BOOK, [text!.key]))!, parts = await one.parts(BOOK);
  assert.ok(studied.sections.every((s) => s.page >= parts[4]!.page && s.page <= parts[4]!.end));

  const two = await freshStore("b"), second = new Shamela(two, get);
  await two.db.run("INSERT INTO notebooks (id, book_id, professor, started_at, updated_at) VALUES ('n', ?, 'X', 1, 1)", BOOK);
  await two.addNote({ ...note, notebooks: ["n"], target: text!.key });
  assert.deepEqual(await two.missing(), [BOOK]);
  await second.restore(BOOK);
  assert.deepEqual([await two.missing(), await two.lacking(), await two.awayIn(BOOK)], [[], [], []]);
  assert.deepEqual((await two.parts(BOOK)).flatMap((x, i) => (x.here ? [i] : [])), [4]);
  assert.equal((await two.textOf(text!.key))!.unit!.key, text!.key, "the same key on every phone");
});

test("pages that arrive after their book was removed are not kept", async () => {
  const store = await freshStore(), sections = read([page(1, "الأول", p("نص."))]);
  const long = { id: BOOK, title: { ur: null, ar: "كتاب", roman: null }, name: "كتاب", author: null, kind: "book" as const, pageCount: 300, edition: 1, hasPdf: false, sections: [], chapters: [] };
  await store.saveShamela(long, [{ page: 1, end: 30 }, { page: 31, end: 60 }], []);
  await store.savePart(long, 0, sections);
  await store.removeBook(BOOK);
  await store.savePart(long, 1, sections);
  for (const table of ["books", "parts", "book_texts", "texts"]) assert.equal((await store.db.get<{ n: number }>(`SELECT count(*) AS n FROM ${table}`))!.n, 0, table);
});

test("authors come after the names, are remembered, and let an added book go first", async () => {
  const store = await freshStore(), ids = Array.from({ length: 12 }, (_, i) => SHAMELA + 20 + i), asked: string[] = [];
  const get: Get = async (path) => {
    asked.push(path);
    await new Promise((r) => setTimeout(r, 2));
    if (path.startsWith("/ajax/books/")) return JSON.stringify({ results: { items: ids.map((id) => ({ id: String(id - SHAMELA), text: `كتاب ${id}` })) } });
    const n = Number(/^\/book\/(\d+)$/.exec(path)?.[1]);
    if (n === 21) throw new Error("lost");
    return n ? `<h1>كتاب</h1><p class="page-sub">${n === 22 ? "" : `<a href="/author/5">مؤلف ${n}</a>`}</p>` : null;
  };
  const shamela = new Shamela(store, get), ask = (which: number[]) => new Promise<Map<number, string | null>>((done) => { const all = new Map<number, string | null>(); shamela.authors(which, (id, a) => { all.set(id, a); if (all.size === which.length) done(all); }); });
  const found = await shamela.search("كتاب");
  assert.ok(found.every((f) => f.author === undefined));
  const first = ask(ids);
  await assert.rejects(shamela.add(SHAMELA + 99, null)); // has no pages here; only its turn matters
  assert.ok(asked.indexOf("/book/99") <= 5, "goes before the authors that still wait");
  const all = await first;
  assert.deepEqual([all.get(ids[0]!), all.get(ids[1]!), all.get(ids[2]!), all.get(ids[11]!)], ["مؤلف 20", null, null, "مؤلف 31"], "one that is lost does not stop the others");
  const again = await shamela.search("كتاب");
  assert.deepEqual(again.filter((f) => f.author === undefined).map((f) => f.id), [ids[1], ids[2]], "only what is not known is asked for again");
});

test("authors are not asked for any more when the search changed, nor without a connection", async () => {
  const store = await freshStore(), ids = Array.from({ length: 20 }, (_, i) => SHAMELA + 20 + i), asked: string[] = [], told: number[] = [];
  let down = false;
  const shamela = new Shamela(store, async (path) => { asked.push(path); await new Promise((r) => setTimeout(r, 2)); if (down) throw new Error("down"); return `<h1>كتاب</h1><p class="page-sub"><a href="/author/5">فلان</a></p>`; });
  shamela.authors(ids, (id) => told.push(id))();
  await new Promise((r) => setTimeout(r, 40));
  assert.deepEqual([asked.length, told.length], [4, 0]);
  assert.equal(await store.recall(`author:${ids[0]}`), "فلان", "what was on its way is kept");
  down = true; asked.length = 0;
  await new Promise<void>((done) => { let n = 0; shamela.authors(ids, (_, a) => { assert.equal(a, null); if (++n === ids.length) done(); }); });
  assert.ok(asked.length < 10, "gives up soon");
});

const hit = (at: string, title: string, text: string) => `<article class="srch-result"><a href="https://shamela.ws/book/${at}"><span class="text-primaryy">${title}</span> <span class="text-gray">[المؤلف]</span></a><span class="srch-page-ref">(ص 3)</span><span class="srch-snippet-text">${text}</span></article>`;
test("a hadith is asked for in the books of hadith first, with its words and nothing else; a saying in all books", async () => {
  const asked: [string, string][][] = [];
  let hadithBooks = hit("735/81", "صحيح البخاري", "«إن الدين يسر»");
  const shamela = new Shamela(await freshStore(), async (path, form) => { assert.equal(path, "/ajax/search"); asked.push(form!); return form!.length > 1 ? hadithBooks : hit("9/2", "كتاب آخر", "قيل: الدين يسر"); });
  assert.deepEqual((await shamela.passages("الدّین یسر", "hadith").found).map((c) => c.key), ["w:735:81"]);
  assert.deepEqual(asked, [[["term", "الدين يسر"], ["aqsam[]", "6"]]], "as Shamela writes its letters");
  hadithBooks = hit("735/99", "صحيح البخاري", "شيء آخر لا صلة له");
  assert.deepEqual((await shamela.passages("الدين يسر", "hadith").found).map((c) => c.key), ["w:9:2"], "what does not fit counts as nothing");
  asked.length = 0;
  await shamela.passages("الدين يسر", "saying").found;
  assert.deepEqual(asked, [[["term", "الدين يسر"]]]);
});

test("on a new phone a mentioned passage is fetched again from its page", async () => {
  const store = await freshStore(), get: Get = async (path) => (path === "/book/735" ? `<h1>كتاب صحيح البخاري</h1><p class="page-sub"><a href="/author/1">البخاري</a></p>` : path === "/ajax/pageContent/735/81" ? JSON.stringify({ pageId: 81, title: "باب", nass: p("حديث آخر.") + p("قال: «إن الدين يسر، ولن يشاد الدين أحد إلا غلبه» (١)", 2) }) : null);
  await store.saveBook(book(5, unit("t:1", "نص")));
  await store.addNote({ notebooks: [await store.start(5, "X")], target: "t:1", from: null, to: null, quote: "", heading: "h", body: "b", said: { kind: "hadith", key: "w:735:81", words: "الدين يسر" } });
  await new Shamela(store, get).mentioned();
  const { text } = (await store.notesIn(5))[0]!.said!;
  assert.deepEqual([text!.name, text!.author, text!.text], ["صحيح البخاري", "البخاري", "إن الدين يسر، ولن يشاد الدين أحد إلا غلبه"]);
  assert.deepEqual(await store.unknown(), []);
});
